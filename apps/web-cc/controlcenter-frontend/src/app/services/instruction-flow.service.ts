import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { Measure, Plan } from './instruction-menu.service';
import { SignalingService } from './signaling.service';
import { CallContextService } from './call-context.service';

/**
 * Ein einzelner Schritt im Live-Ablauf zwischen Leitstelle und Ersthelfer.
 * Pläne werden beim Hinzufügen in ihre einzelnen Maßnahmen aufgelöst, damit jeder
 * Schritt einzeln abgearbeitet und eingefroren werden kann.
 */
export interface FlowStep {
  uid: string;
  measureId: number;
  name: string;
  description: string;
  imageUrl?: string;
  tags: string[];
  measure: Measure;
  /** Gesetzt, wenn der Schritt aus einem Plan stammt */
  planId?: number;
  planName?: string;
  /** Eindeutige Kennung einer Plan-Übergabe (gleicher Plan kann mehrfach übergeben werden) */
  planInstanceId?: string;
  /** Zeitpunkt der Übergabe an den Ersthelfer (ISO) */
  addedAt: string;
  /** Zeitpunkt, an dem der Ersthelfer „Weiter“ gedrückt hat (ISO) – Schritt ist dann eingefroren */
  completedAt?: string;
}

export interface RemovedStepEntry {
  step: FlowStep;
  index: number;
}

/** Eintrag im persistierten Maßnahmenverlauf des Einsatzprotokolls */
export interface InstructionHistoryEntry {
  order: number;
  name: string;
  planName?: string | null;
  addedAt: string;
  completedAt?: string | null;
  status: 'erledigt' | 'offen';
}

/** Liest den im Protokoll gespeicherten Verlauf robust ein (leer bei fehlenden/ungültigen Daten). */
export function parseInstructionHistory(raw?: string | null): InstructionHistoryEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as InstructionHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

interface MobileProgress {
  currentUid?: string | null;
  completed?: { uid: string; completedAt?: string }[];
}

const FLOW_STORAGE_PREFIX = 'rg_flow_state_';

@Injectable({ providedIn: 'root' })
export class InstructionFlowService {
  private signaling = inject(SignalingService);
  private callContext = inject(CallContextService);
  private lastHydratedCallId: string | null = null;

  /** Erledigte (eingefrorene) Schritte in Abschluss-Reihenfolge */
  readonly completedSteps = signal<FlowStep[]>([]);
  /** Offene Schritte in der Reihenfolge, in der der Ersthelfer sie abarbeitet */
  readonly pendingSteps = signal<FlowStep[]>([]);
  /** Schritt, der laut Mobile App gerade angezeigt wird */
  readonly currentUid = signal<string | null>(null);
  /** true, sobald der aktuelle Stand an das Handy übertragen wurde */
  readonly synced = signal<boolean>(false);

  readonly canReachMobileSignal = computed(() => {
    const sigConnected =
      typeof this.signaling.connected === 'function'
        ? this.signaling.connected()
        : this.signaling.isConnected;
    const callId = this.callContext.activeCallIdSignal();
    return sigConnected && !!callId;
  });

  readonly currentStep = computed(() => {
    const pending = this.pendingSteps();
    const uid = this.currentUid();
    return pending.find((s) => s.uid === uid) ?? pending[0] ?? null;
  });
  readonly totalSteps = computed(() => this.completedSteps().length + this.pendingSteps().length);
  readonly hasSteps = computed(() => this.totalSteps() > 0);
  readonly canGoPrevious = computed(() => this.completedSteps().length > 0);

  constructor() {
    this.signaling.on('instruction-progress', (payload: any) => {
      if (!this.isFromActiveCall(payload)) return;
      this.applyProgress(payload.progress as MobileProgress);
    });

    // Handy hat (neu) verbunden und fragt nach dem aktuellen Stand
    this.signaling.on('instruction-sync-request', (payload: any) => {
      if (!this.isFromActiveCall(payload)) return;
      this.sync();
    });

    effect(() => {
      const callId = this.callContext.activeCallIdSignal();
      const reachable = this.canReachMobileSignal();

      untracked(() => {
        if (callId && callId !== this.lastHydratedCallId) {
          this.lastHydratedCallId = callId;
          if (!this.hasSteps()) {
            this.hydrateForCall(callId);
          }
        } else if (!callId) {
          this.lastHydratedCallId = null;
        }

        if (reachable && !this.synced() && this.pendingSteps().length > 0) {
          this.sync();
        }
      });
    });
  }

  get canReachMobile(): boolean {
    this.canReachMobileSignal();
    return this.signaling.isConnected && !!this.callContext.getActiveCallId();
  }

  // ── Hinzufügen ───────────────────────────────────────────────────────
  addMeasure(measure: Measure, index?: number): FlowStep[] {
    return this.insert([this.createStep(measure)], index);
  }

  addPlan(plan: Plan, index?: number): FlowStep[] {
    const planInstanceId = this.newUid('planrun');
    const steps = (plan.measures ?? []).map((m) =>
      this.createStep(m, {
        planId: plan.id,
        planName: plan.name,
        planInstanceId,
        fallbackTags: plan.tags,
      }),
    );
    return this.insert(steps, index);
  }

  // ── Bearbeiten offener Schritte (erledigte bleiben unangetastet) ─────
  removePending(uid: string): void {
    this.pendingSteps.update((list) => list.filter((s) => s.uid !== uid));
    this.syncOptimisticCurrentUid();
    this.persistState();
    this.sync();
  }

  removePlanInstance(planInstanceId: string): void {
    this.pendingSteps.update((list) => list.filter((s) => s.planInstanceId !== planInstanceId));
    this.syncOptimisticCurrentUid();
    this.persistState();
    this.sync();
  }

  movePending(previousIndex: number, currentIndex: number): void {
    if (previousIndex === currentIndex) return;
    this.pendingSteps.update((list) => {
      const next = [...list];
      const [moved] = next.splice(previousIndex, 1);
      if (!moved) return list;
      next.splice(Math.max(0, Math.min(currentIndex, next.length)), 0, moved);
      return next;
    });
    this.syncOptimisticCurrentUid();
    this.persistState();
    this.sync();
  }

  /** Zieht einen oder mehrere offene Schritte sofort an Position 0 (aktuell beim Ersthelfer). */
  promoteStepsToFront(uids: string[]): void {
    if (!uids.length) return;
    const targetSet = new Set(uids);
    this.pendingSteps.update((list) => {
      const promoted = list.filter((s) => targetSet.has(s.uid));
      if (!promoted.length) return list;
      const rest = list.filter((s) => !targetSet.has(s.uid));
      return [...promoted, ...rest];
    });
    this.syncOptimisticCurrentUid();
    this.persistState();
    this.sync();
  }

  clearPending(): void {
    this.pendingSteps.set([]);
    this.syncOptimisticCurrentUid();
    this.persistState();
    this.sync();
  }

  /** Stellt entfernte offene Schritte nach einem versehentlichen Löschen wieder her (Undo). */
  restorePendingSnapshot(snapshot: FlowStep[]): void {
    const completedUids = new Set(this.completedSteps().map((s) => s.uid));
    const restored = snapshot
      .filter((s) => !completedUids.has(s.uid))
      .map((s) => ({ ...s, completedAt: undefined }));
    this.pendingSteps.set(restored);
    this.syncOptimisticCurrentUid();
    this.persistState();
    this.sync();
  }

  /**
   * Chirurgisches Undo: Fügt ausschließlich die zuvor entfernten Schritte wieder an ihren
   * ursprünglichen Positionen ein, ohne zwischenzeitlich neu ergänzte Schritte zu verlieren.
   */
  reinsertRemovedSteps(entries: RemovedStepEntry[]): void {
    if (!entries.length) return;
    const completedUids = new Set(this.completedSteps().map((s) => s.uid));

    this.pendingSteps.update((list) => {
      const next = [...list];
      const existingUids = new Set(next.map((s) => s.uid));
      const sorted = [...entries].sort((a, b) => a.index - b.index);

      for (const entry of sorted) {
        if (completedUids.has(entry.step.uid) || existingUids.has(entry.step.uid)) continue;
        const pos = Math.max(0, Math.min(entry.index, next.length));
        next.splice(pos, 0, { ...entry.step, completedAt: undefined });
        existingUids.add(entry.step.uid);
      }
      return next;
    });

    this.syncOptimisticCurrentUid();
    this.persistState();
    this.sync();
  }

  /** Disponent schaltet den aktuellen Schritt am Handy weiter (gleiches Verhalten wie „Weiter“ am Handy). */
  requestAdvance(): void {
    const targetId = this.callContext.getActiveCallId();
    if (!targetId || !this.signaling.isConnected) return;
    this.signaling.emit('instruction-next', { from: 'controlcenter', to: targetId });
  }

  /** Disponent schaltet am Handy zum vorherigen erledigten Schritt zurück (#161). */
  requestPrevious(): void {
    const targetId = this.callContext.getActiveCallId();
    if (!targetId || !this.signaling.isConnected || this.completedSteps().length === 0) return;
    this.signaling.emit('instruction-previous', { from: 'controlcenter', to: targetId });
  }

  // ── Synchronisation ──────────────────────────────────────────────────
  /** Überträgt die offenen Schritte (in Reihenfolge) an die Mobile App. */
  sync(): void {
    const targetId = this.callContext.getActiveCallId();
    if (!targetId || !this.signaling.isConnected) {
      this.synced.set(false);
      return;
    }

    this.signaling.emit('instruction-queue', {
      from: 'controlcenter',
      to: targetId,
      items: this.pendingSteps().map((s) => ({
        uid: s.uid,
        id: s.measureId,
        name: s.name,
        description: s.description,
        imageUrl: s.imageUrl,
        planName: s.planName,
        tags: s.tags,
      })),
    });
    this.synced.set(true);
  }

  private applyProgress(progress?: MobileProgress): void {
    if (!progress) return;

    const hasCompletedArray = Array.isArray(progress.completed);
    const completions = new Map<string, string>();
    for (const c of progress.completed ?? []) {
      if (c?.uid) completions.set(c.uid, c.completedAt || new Date().toISOString());
    }

    // 1. Rückwärts-Navigation (#161): Schritte, die am Handy nicht mehr erledigt sind,
    //    werden aus completedSteps zurück an den Anfang von pendingSteps geholt.
    if (hasCompletedArray) {
      const reopened = this.completedSteps().filter((s) => !completions.has(s.uid));
      if (reopened.length > 0) {
        const reopenedUids = new Set(reopened.map((s) => s.uid));
        const restoredSteps = reopened.map((s) => ({ ...s, completedAt: undefined }));
        this.completedSteps.update((list) => list.filter((s) => !reopenedUids.has(s.uid)));
        this.pendingSteps.update((list) => [
          ...restoredSteps,
          ...list.filter((s) => !reopenedUids.has(s.uid)),
        ]);
      }
    }

    // 2. Vorwärts-Abschluss: offene Schritte, die am Handy abgeschlossen wurden, einfrieren.
    const newlyCompleted = this.pendingSteps()
      .filter((s) => completions.has(s.uid))
      .map((s) => ({ ...s, completedAt: completions.get(s.uid)! }))
      .sort((a, b) => a.completedAt.localeCompare(b.completedAt));

    if (newlyCompleted.length > 0) {
      const doneUids = new Set(newlyCompleted.map((s) => s.uid));
      this.pendingSteps.update((list) => list.filter((s) => !doneUids.has(s.uid)));
      this.completedSteps.update((list) => [...list, ...newlyCompleted]);
    }

    this.currentUid.set(progress.currentUid ?? null);
    this.persistState();
  }

  // ── Protokoll ────────────────────────────────────────────────────────
  buildHistory(): InstructionHistoryEntry[] {
    const completed = this.completedSteps().map((s) => ({ step: s, status: 'erledigt' as const }));
    const pending = this.pendingSteps().map((s) => ({ step: s, status: 'offen' as const }));

    return [...completed, ...pending].map(({ step, status }, i) => ({
      order: i + 1,
      name: step.name,
      planName: step.planName ?? null,
      addedAt: step.addedAt,
      completedAt: step.completedAt ?? null,
      status,
    }));
  }

  /** Setzt den Ablauf für einen neuen Einsatz zurück. */
  reset(): void {
    const callId = this.callContext.getActiveCallId();
    if (callId) {
      this.clearStoredState(callId);
    }
    this.completedSteps.set([]);
    this.pendingSteps.set([]);
    this.currentUid.set(null);
    this.synced.set(false);
  }

  // ── Helpers ──────────────────────────────────────────────────────────
  private insert(steps: FlowStep[], index?: number): FlowStep[] {
    if (steps.length === 0) return [];
    this.pendingSteps.update((list) => {
      const next = [...list];
      const at = index === undefined ? next.length : Math.max(0, Math.min(index, next.length));
      next.splice(at, 0, ...steps);
      return next;
    });
    this.syncOptimisticCurrentUid();
    this.persistState();
    this.sync();
    return steps;
  }

  private syncOptimisticCurrentUid(): void {
    this.currentUid.set(this.pendingSteps()[0]?.uid ?? null);
  }

  private persistState(): void {
    const callId = this.callContext.getActiveCallId();
    if (!callId || typeof sessionStorage === 'undefined') return;
    try {
      sessionStorage.setItem(
        `${FLOW_STORAGE_PREFIX}${callId}`,
        JSON.stringify({
          completedSteps: this.completedSteps(),
          pendingSteps: this.pendingSteps(),
          currentUid: this.currentUid(),
        }),
      );
    } catch {
      // sessionStorage evtl. deaktiviert oder voll
    }
  }

  private hydrateForCall(callId: string): void {
    if (typeof sessionStorage === 'undefined') return;
    try {
      const raw = sessionStorage.getItem(`${FLOW_STORAGE_PREFIX}${callId}`);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        completedSteps?: FlowStep[];
        pendingSteps?: FlowStep[];
        currentUid?: string | null;
      };
      if (Array.isArray(parsed.completedSteps)) {
        this.completedSteps.set(parsed.completedSteps);
      }
      if (Array.isArray(parsed.pendingSteps)) {
        this.pendingSteps.set(parsed.pendingSteps);
      }
      this.currentUid.set(parsed.currentUid ?? parsed.pendingSteps?.[0]?.uid ?? null);
    } catch {
      // Beschädigten Speicherstand ignorieren
    }
  }

  private clearStoredState(callId: string): void {
    if (typeof sessionStorage === 'undefined') return;
    try {
      sessionStorage.removeItem(`${FLOW_STORAGE_PREFIX}${callId}`);
    } catch {
      // Ignorieren
    }
  }

  private createStep(
    measure: Measure,
    plan?: { planId: number; planName: string; planInstanceId: string; fallbackTags?: string[] },
  ): FlowStep {
    return {
      uid: this.newUid('step'),
      measureId: measure.id,
      name: measure.name,
      description: measure.description ?? '',
      imageUrl: measure.imageUrl,
      tags: measure.tags?.length ? [...measure.tags] : [...(plan?.fallbackTags ?? [])],
      measure,
      planId: plan?.planId,
      planName: plan?.planName,
      planInstanceId: plan?.planInstanceId,
      addedAt: new Date().toISOString(),
    };
  }

  private newUid(prefix: string): string {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  private isFromActiveCall(payload: any): boolean {
    const activeId = this.callContext.getActiveCallId();
    return !!activeId && payload?.from === activeId;
  }
}
