import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { VideoCall } from './video-call';
import { SignalingService } from '../services/signaling.service';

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
});
