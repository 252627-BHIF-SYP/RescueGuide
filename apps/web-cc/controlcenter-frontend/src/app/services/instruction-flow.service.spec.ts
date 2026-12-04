import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { InstructionFlowService } from './instruction-flow.service';
import { SignalingService } from './signaling.service';
import { CallContextService } from './call-context.service';
import { Measure } from './instruction-menu.service';

describe('InstructionFlowService', () => {
  let service: InstructionFlowService;
  let callContext: CallContextService;
  let listeners: Map<string, Set<(data: any) => void>>;
  let emittedEvents: { event: string; payload: any }[];
  let connected: boolean;

  const sampleMeasureA: Measure = {
    id: 1,
    name: 'Herzdruckmassage (Erwachsene)',
    description: '30-mal kräftig drücken.',
    tags: ['Reanimation'],
  };

  const sampleMeasureB: Measure = {
    id: 2,
    name: 'Beatmung (Erwachsene)',
    description: '2-mal beatmen.',
    tags: ['Atmung'],
  };

  function triggerSignal(event: string, payload: any): void {
    listeners.get(event)?.forEach((cb) => cb(payload));
  }

  beforeEach(() => {
    try { sessionStorage.clear(); } catch {}
    listeners = new Map();
    emittedEvents = [];
    connected = true;

    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        CallContextService,
        InstructionFlowService,
        {
          provide: SignalingService,
          useValue: {
            get isConnected() {
              return connected;
            },
            on: (event: string, cb: (data: any) => void) => {
              if (!listeners.has(event)) listeners.set(event, new Set());
              listeners.get(event)!.add(cb);
            },
            off: (event: string, cb?: (data: any) => void) => {
              if (cb) listeners.get(event)?.delete(cb);
              else listeners.delete(event);
            },
            emit: (event: string, payload: any) => {
              emittedEvents.push({ event, payload });
            },
          },
        },
      ],
    });

    callContext = TestBed.inject(CallContextService);
    callContext.setActiveCallId('mobile-user-1');
    service = TestBed.inject(InstructionFlowService);
  });

  afterEach(() => {
    service.reset();
    try { sessionStorage.clear(); } catch {}
  });

  it('should not emit instruction-previous when no completed steps exist (#161)', () => {
    service.addMeasure(sampleMeasureA);
    emittedEvents = [];

    expect(service.canGoPrevious()).toBeFalse();
    service.requestPrevious();

    expect(emittedEvents.some((e) => e.event === 'instruction-previous')).toBeFalse();
  });

  it('should freeze completed steps on progress and emit instruction-previous when steps exist (#161)', () => {
    service.addMeasure(sampleMeasureA);
    service.addMeasure(sampleMeasureB);

    const [stepA, stepB] = service.pendingSteps();
    expect(service.currentStep()?.uid).toBe(stepA.uid);

    triggerSignal('instruction-progress', {
      from: 'mobile-user-1',
      progress: {
        currentUid: stepB.uid,
        completed: [{ uid: stepA.uid, completedAt: '2026-12-04T12:00:00.000Z' }],
      },
    });

    expect(service.completedSteps().map((s) => s.uid)).toEqual([stepA.uid]);
    expect(service.pendingSteps().map((s) => s.uid)).toEqual([stepB.uid]);
    expect(service.currentStep()?.uid).toBe(stepB.uid);
    expect(service.canGoPrevious()).toBeTrue();

    emittedEvents = [];
    service.requestPrevious();
    expect(emittedEvents).toEqual([
      {
        event: 'instruction-previous',
        payload: { from: 'controlcenter', to: 'mobile-user-1' },
      },
    ]);
  });

  it('should restore a completed step back to pending front when mobile steps backwards (#161)', () => {
    service.addMeasure(sampleMeasureA);
    service.addMeasure(sampleMeasureB);
    const [stepA, stepB] = service.pendingSteps();

    // Alle Schritte abschließen
    triggerSignal('instruction-progress', {
      from: 'mobile-user-1',
      progress: {
        currentUid: null,
        completed: [
          { uid: stepA.uid, completedAt: '2026-12-04T12:00:00.000Z' },
          { uid: stepB.uid, completedAt: '2026-12-04T12:01:00.000Z' },
        ],
      },
    });

    expect(service.completedSteps().length).toBe(2);
    expect(service.pendingSteps().length).toBe(0);
    expect(service.currentStep()).toBeNull();

    // Einen Schritt zurückgehen -> stepB wird wieder aktiv
    triggerSignal('instruction-progress', {
      from: 'mobile-user-1',
      progress: {
        currentUid: stepB.uid,
        completed: [{ uid: stepA.uid, completedAt: '2026-12-04T12:00:00.000Z' }],
      },
    });

    expect(service.completedSteps().map((s) => s.uid)).toEqual([stepA.uid]);
    expect(service.pendingSteps().map((s) => s.uid)).toEqual([stepB.uid]);
    expect(service.pendingSteps()[0].completedAt).toBeUndefined();
    expect(service.currentStep()?.uid).toBe(stepB.uid);
  });

  it('should restore pending snapshot on undo while excluding completed steps (F1)', () => {
    service.addMeasure(sampleMeasureA);
    service.addMeasure(sampleMeasureB);
    const snapshot = [...service.pendingSteps()];
    const [stepA, stepB] = snapshot;

    triggerSignal('instruction-progress', {
      from: 'mobile-user-1',
      progress: {
        currentUid: stepB.uid,
        completed: [{ uid: stepA.uid, completedAt: '2026-12-04T12:00:00.000Z' }],
      },
    });

    service.clearPending();
    expect(service.pendingSteps().length).toBe(0);

    service.restorePendingSnapshot(snapshot);
    expect(service.pendingSteps().map((s) => s.uid)).toEqual([stepB.uid]);
  });

  it('should surgically reinsert removed steps without overwriting newly added steps (F3)', () => {
    service.addMeasure(sampleMeasureA);
    const [stepA] = service.pendingSteps();
    service.removePending(stepA.uid);

    service.addMeasure(sampleMeasureB);
    const [stepB] = service.pendingSteps();

    service.reinsertRemovedSteps([{ step: stepA, index: 0 }]);
    expect(service.pendingSteps().map((s) => s.uid)).toEqual([stepA.uid, stepB.uid]);
    expect(service.currentStep()?.uid).toBe(stepA.uid);
  });

  it('should optimistically promote index-0 step to currentStep on movePending (F10)', () => {
    service.addMeasure(sampleMeasureA);
    service.addMeasure(sampleMeasureB);
    const [stepA, stepB] = service.pendingSteps();
    expect(service.currentStep()?.uid).toBe(stepA.uid);

    service.movePending(1, 0);
    expect(service.pendingSteps().map((s) => s.uid)).toEqual([stepB.uid, stepA.uid]);
    expect(service.currentStep()?.uid).toBe(stepB.uid);
  });

  it('should persist flow state in sessionStorage and clear it on reset (F19)', () => {
    service.addMeasure(sampleMeasureA);
    const storedRaw = sessionStorage.getItem('rg_flow_state_mobile-user-1');
    expect(storedRaw).toBeTruthy();
    expect(storedRaw).toContain('Herzdruckmassage');

    service.reset();
    expect(sessionStorage.getItem('rg_flow_state_mobile-user-1')).toBeNull();
  });

  it('should promote queued steps to front preserving relative order (F1)', () => {
    const [stepA] = service.addMeasure(sampleMeasureA);
    const [stepB] = service.addMeasure(sampleMeasureB);
    expect(service.currentStep()?.uid).toBe(stepA.uid);

    service.promoteStepsToFront([stepB.uid]);
    expect(service.pendingSteps().map((s) => s.uid)).toEqual([stepB.uid, stepA.uid]);
    expect(service.currentStep()?.uid).toBe(stepB.uid);
  });
});
