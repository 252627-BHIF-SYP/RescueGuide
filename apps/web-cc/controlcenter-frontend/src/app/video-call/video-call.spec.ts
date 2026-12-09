import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { VideoCall } from './video-call';
import { SignalingService } from '../services/signaling.service';
import { EmergencyService } from '../services/emergency.service';

describe('VideoCall', () => {
  let component: VideoCall;
  let fixture: ComponentFixture<VideoCall>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [VideoCall],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideRouter([]),
        {
          provide: SignalingService,
          useValue: {
            connect: () => {},
            on: () => {},
            off: () => {},
            emit: () => {},
            disconnect: () => {},
            isConnected: false,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(VideoCall);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should render without fit toggle, use contain object-fit, and compute aspect ratio from video metadata (#156)', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const videoEl = component.remoteVideo.nativeElement;

    expect(compiled.querySelector('.fit-toggle-btn')).toBeNull();
    expect(getComputedStyle(videoEl).objectFit).toBe('contain');
    expect(component.effectiveAspectRatio()).toBeCloseTo(9 / 16, 3);

    Object.defineProperty(videoEl, 'videoWidth', { value: 1920, configurable: true });
    Object.defineProperty(videoEl, 'videoHeight', { value: 1080, configurable: true });
    videoEl.dispatchEvent(new Event('loadedmetadata'));
    fixture.detectChanges();

    expect(component.orientationMode()).toBe('landscape');
    expect(component.effectiveAspectRatio()).toBeCloseTo(16 / 9, 3);
  });

  it('should toggle portrait/landscape orientation manually and emit change (#154)', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const emitted: Array<'portrait' | 'landscape'> = [];
    const sub = component.orientationChange.subscribe((mode) => emitted.push(mode));

    const toggleBtn = compiled.querySelector('.orientation-toggle-btn') as HTMLButtonElement;
    const wrapper = compiled.querySelector('.video-wrapper') as HTMLElement;
    expect(toggleBtn).toBeTruthy();
    expect(wrapper.classList.contains('is-landscape')).toBeFalse();

    toggleBtn.click();
    fixture.detectChanges();

    expect(component.orientationMode()).toBe('landscape');
    expect(wrapper.classList.contains('is-landscape')).toBeTrue();
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');
    expect(emitted).toEqual(['landscape']);

    toggleBtn.click();
    fixture.detectChanges();

    expect(component.orientationMode()).toBe('portrait');
    expect(wrapper.classList.contains('is-landscape')).toBeFalse();
    expect(emitted).toEqual(['landscape', 'portrait']);

    sub.unsubscribe();
  });

  it('should open a pop-out window instead of fullscreen and restore cleanly on return/close (#167)', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.fullscreen-btn')).toBeNull();

    const popoutDoc = document.implementation.createHTMLDocument('Popout');
    const listeners: Record<string, Array<() => void>> = {};
    const popoutEvents: boolean[] = [];
    const sub = component.popoutChange.subscribe((val) => popoutEvents.push(val));
    let isPopupClosed = false;
    const mockPopup = {
      document: popoutDoc,
      get closed() {
        return isPopupClosed;
      },
      focus: jasmine.createSpy('focus'),
      resizeTo: jasmine.createSpy('resizeTo'),
      close: jasmine.createSpy('close').and.callFake(() => {
        isPopupClosed = true;
      }),
      addEventListener: jasmine.createSpy('addEventListener').and.callFake((ev: string, cb: () => void) => {
        listeners[ev] = listeners[ev] ?? [];
        listeners[ev].push(cb);
      }),
    } as unknown as Window;

    const openSpy = spyOn(window, 'open').and.returnValue(mockPopup);
    const popoutBtn = compiled.querySelector('.popout-btn') as HTMLButtonElement;
    expect(popoutBtn).toBeTruthy();

    popoutBtn.click();
    fixture.detectChanges();

    expect(openSpy).toHaveBeenCalled();
    expect(component.isPoppedOut()).toBeTrue();
    expect(popoutEvents).toEqual([true]);
    expect(popoutBtn.getAttribute('aria-pressed')).toBe('true');
    expect(compiled.querySelector('.feed-popout-placeholder')).toBeTruthy();
    expect(popoutDoc.querySelector('.popout-topbar')).toBeTruthy();
    expect(popoutDoc.querySelector('.popout-video')).toBeTruthy();

    // Orientation segment (Hoch | Quer) inside pop-out window switches cleanly & resizes popup
    const portraitBtn = popoutDoc.querySelector('.popout-orient-portrait') as HTMLButtonElement;
    const landscapeBtn = popoutDoc.querySelector('.popout-orient-landscape') as HTMLButtonElement;
    expect(portraitBtn).toBeTruthy();
    expect(landscapeBtn).toBeTruthy();
    expect(portraitBtn.getAttribute('aria-pressed')).toBe('true');
    expect(landscapeBtn.getAttribute('aria-pressed')).toBe('false');

    landscapeBtn.click();
    fixture.detectChanges();
    expect(component.orientationMode()).toBe('landscape');
    expect((mockPopup as any).resizeTo).toHaveBeenCalledWith(960, 560);
    expect(landscapeBtn.getAttribute('aria-pressed')).toBe('true');
    expect(portraitBtn.getAttribute('aria-pressed')).toBe('false');

    portraitBtn.click();
    fixture.detectChanges();
    expect(component.orientationMode()).toBe('portrait');
    expect((mockPopup as any).resizeTo).toHaveBeenCalledWith(460, 800);
    expect(portraitBtn.getAttribute('aria-pressed')).toBe('true');
    expect(landscapeBtn.getAttribute('aria-pressed')).toBe('false');

    // Closing via placeholder "Hierher zurückholen" restores inline feed
    const returnBtn = Array.from(compiled.querySelectorAll('.popout-action-btn')).find((b) =>
      b.textContent?.includes('Hierher zurückholen'),
    ) as HTMLButtonElement;
    expect(returnBtn).toBeTruthy();
    returnBtn.click();
    fixture.detectChanges();

    expect((mockPopup as any).close).toHaveBeenCalled();
    expect(component.isPoppedOut()).toBeFalse();
    expect(popoutEvents).toEqual([true, false]);
    expect(compiled.querySelector('.feed-popout-placeholder')).toBeNull();

    // Also handle beforeunload from external popup close
    isPopupClosed = false;
    popoutBtn.click();
    fixture.detectChanges();
    expect(component.isPoppedOut()).toBeTrue();
    listeners['beforeunload']?.forEach((cb) => cb());
    fixture.detectChanges();
    expect(component.isPoppedOut()).toBeFalse();
    expect(popoutEvents).toEqual([true, false, true, false]);
    sub.unsubscribe();
  });

  it('should set popoutBlocked when browser blocks window.open (#167)', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    spyOn(window, 'open').and.returnValue(null);

    const popoutBtn = compiled.querySelector('.popout-btn') as HTMLButtonElement;
    popoutBtn.click();
    fixture.detectChanges();

    expect(component.isPoppedOut()).toBeFalse();
    expect(component.popoutBlocked()).toBeTrue();
    expect(compiled.querySelector('.popout-blocked-toast')).toBeTruthy();
  });

  it('should expose unmuted remote audio by default, toggle speaker/mic, and alert on missing mic (F4)', async () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const videoEl = component.remoteVideo.nativeElement;
    expect(videoEl.muted).toBeFalse();

    const mockAudioTrack = { enabled: true, kind: 'audio', stop: jasmine.createSpy('stop') } as unknown as MediaStreamTrack;
    const mockLocalStream = {
      getTracks: () => [mockAudioTrack],
      getAudioTracks: () => [mockAudioTrack],
    } as unknown as MediaStream;

    component.activeCallId = 'caller-1';
    component.localStream = mockLocalStream;
    component.hasLocalMic.set(true);
    fixture.detectChanges();

    const speakerBtn = compiled.querySelector('.speaker-btn') as HTMLButtonElement;
    const micBtn = compiled.querySelector('.mic-btn') as HTMLButtonElement;
    expect(speakerBtn).toBeTruthy();
    expect(micBtn).toBeTruthy();
    expect(speakerBtn.querySelector('span')).toBeNull();
    expect(micBtn.querySelector('span')).toBeNull();
    expect(speakerBtn.getAttribute('aria-label')).toContain('Ton');
    expect(micBtn.getAttribute('aria-label')).toContain('Mikrofon');
    expect(component.isRemoteMuted()).toBeFalse();

    speakerBtn.click();
    fixture.detectChanges();
    expect(component.isRemoteMuted()).toBeTrue();
    expect(videoEl.muted).toBeTrue();

    speakerBtn.click();
    fixture.detectChanges();
    expect(component.isRemoteMuted()).toBeFalse();
    expect(videoEl.muted).toBeFalse();

    micBtn.click();
    fixture.detectChanges();
    expect(component.isMicMuted()).toBeTrue();
    expect(mockAudioTrack.enabled).toBeFalse();

    spyOn(navigator.mediaDevices, 'getUserMedia').and.returnValue(Promise.reject(new Error('Permission denied')));
    await component.retryMicrophone();
    fixture.detectChanges();

    expect(component.hasLocalMic()).toBeFalse();
    expect(compiled.querySelector('.mic-alert[role="alert"]')).toBeTruthy();
  });

  it('should gate LIVE badge on connectionState === live and show degraded/failed/ended banners (F5)', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    component.activeCallId = 'socket-raw-999';
    component.connectionState.set('connecting');
    component.connectionMessage.set('Verbinde mit Ersthelfer…');
    fixture.detectChanges();

    const badge = compiled.querySelector('.live-pill') as HTMLElement;
    expect(badge).toBeTruthy();
    expect(badge.textContent?.trim()).not.toContain('LIVE');
    expect(badge.textContent?.trim()).toContain('VERBINDE');

    component.connectionState.set('degraded');
    component.connectionMessage.set('Nur Audio aktiv – kein Videosignal.');
    fixture.detectChanges();
    expect(compiled.querySelector('.live-pill')?.textContent).toContain('NUR AUDIO');
    expect(compiled.querySelector('.connection-alert[role="status"]')).toBeTruthy();

    component.connectionState.set('reconnecting');
    component.connectionMessage.set('Verbindung unterbrochen – Audio/Protokoll bleiben aktiv.');
    fixture.detectChanges();
    expect(compiled.querySelector('.connection-alert[role="alert"]')).toBeTruthy();

    component.connectionState.set('live');
    component.connectionMessage.set(null);
    fixture.detectChanges();
    expect(compiled.querySelector('.live-pill')?.textContent).toContain('LIVE');

    component.connectionState.set('failed');
    component.connectionMessage.set('Verbindung fehlgeschlagen – Protokoll bleibt aktiv.');
    fixture.detectChanges();
    expect(compiled.querySelector('.connection-alert[role="alert"]')).toBeTruthy();
  });

  it('should keep standby above hidden remote video until video track is active (F23)', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const standby = compiled.querySelector('.feed-standby') as HTMLElement;
    const videoEl = compiled.querySelector('.remote-feed') as HTMLVideoElement;

    expect(standby).toBeTruthy();
    expect(Number(getComputedStyle(standby).zIndex)).toBeGreaterThan(Number(getComputedStyle(videoEl).zIndex));
    expect(videoEl.classList.contains('is-hidden')).toBeTrue();

    component.hasVideoTrack.set(true);
    fixture.detectChanges();
    expect(compiled.querySelector('.feed-standby')).toBeNull();
    expect(videoEl.classList.contains('is-hidden')).toBeFalse();
  });

  it('should clear remoteVideo srcObject and pause on closeConnection (F24)', () => {
    const videoEl = component.remoteVideo.nativeElement;
    const pauseSpy = spyOn(videoEl, 'pause');
    const fakeTrack = { stop: jasmine.createSpy('stop'), onmute: null, onunmute: null, onended: null };
    const fakeStream = { getTracks: () => [fakeTrack] } as unknown as MediaStream;
    Object.defineProperty(videoEl, 'srcObject', { value: fakeStream, writable: true, configurable: true });

    component.activeCallId = 'caller-1';
    component.hasVideoTrack.set(true);
    component.endCall(false);
    fixture.detectChanges();

    expect(pauseSpy).toHaveBeenCalled();
    expect(videoEl.srcObject).toBeNull();
    expect(fakeTrack.stop).toHaveBeenCalled();
    expect(component.hasVideoTrack()).toBeFalse();
  });

  it('should render friendly caller name instead of raw activeCallId in unified feed-top-bar (F27)', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const emergencyService = TestBed.inject(EmergencyService);
    component.activeCallId = 'socket-xyz-12345';
    component.connectionState.set('live');
    fixture.detectChanges();

    expect(compiled.querySelector('.feed-top-bar .feed-overlay')).toBeTruthy();
    expect(compiled.querySelector('.feed-top-bar .feed-controls')).toBeTruthy();
    expect(compiled.querySelector('.feed-status')?.textContent?.trim()).toBe('Ersthelfer');

    emergencyService.updateProtocol({ callerName: 'Anna Musterfrau' });
    fixture.detectChanges();
    expect(compiled.querySelector('.feed-status')?.textContent?.trim()).toBe('Anna Musterfrau');
  });

  it('should build accessible popout with lang="de", h1, main, and close on Escape (F30)', () => {
    const popoutDoc = document.implementation.createHTMLDocument('VideoPopout');
    let isPopupClosed = false;
    const mockPopup = {
      document: popoutDoc,
      get closed() {
        return isPopupClosed;
      },
      focus: jasmine.createSpy('focus'),
      resizeTo: jasmine.createSpy('resizeTo'),
      close: jasmine.createSpy('close').and.callFake(() => {
        isPopupClosed = true;
      }),
      addEventListener: jasmine.createSpy('addEventListener'),
      removeEventListener: jasmine.createSpy('removeEventListener'),
    } as unknown as Window;

    spyOn(window, 'open').and.returnValue(mockPopup);
    component.openVideoPopout();
    fixture.detectChanges();

    expect(popoutDoc.documentElement.lang).toBe('de');
    expect(popoutDoc.querySelector('h1.popout-heading')?.textContent).toBe('Live-Video');
    expect(popoutDoc.querySelector('main.popout-stage')).toBeTruthy();
    expect(popoutDoc.querySelector('.popout-video')?.getAttribute('aria-label')).toBe('Live-Video vom Ersthelfer');
    expect(popoutDoc.querySelector('.popout-header-left .popout-identity-pill')).toBeTruthy();
    expect(popoutDoc.querySelector('.popout-header-actions .popout-return-btn')).toBeTruthy();
    expect(popoutDoc.querySelector('.popout-controls .popout-media-group')).toBeTruthy();
    expect(popoutDoc.querySelector('.popout-controls .popout-orient-segment')).toBeTruthy();

    const popoutSpeakerBtn = popoutDoc.querySelector('.popout-speaker-btn') as HTMLButtonElement;
    const popoutMicBtn = popoutDoc.querySelector('.popout-mic-btn') as HTMLButtonElement;
    expect(popoutSpeakerBtn.textContent?.trim()).toBe('');
    expect(popoutMicBtn.textContent?.trim()).toBe('');
    expect(popoutSpeakerBtn.getAttribute('aria-label')).toContain('Ton');
    expect(popoutMicBtn.getAttribute('aria-label')).toContain('Mikrofon');

    const emergencyService = TestBed.inject(EmergencyService);
    emergencyService.updateProtocol({ callerName: 'Max Muster' });
    TestBed.flushEffects();
    fixture.detectChanges();
    expect(popoutDoc.querySelector('.popout-caller')?.textContent).toBe('Max Muster');

    popoutDoc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    fixture.detectChanges();
    expect(component.isPoppedOut()).toBeFalse();
  });
});
