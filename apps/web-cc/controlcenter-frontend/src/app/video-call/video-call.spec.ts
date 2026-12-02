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

  it('should enter fallback fullscreen when native fullscreen rejects and exit on Escape (#155)', async () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const wrapper = component.videoWrapper.nativeElement;
    spyOn(wrapper, 'requestFullscreen').and.returnValue(Promise.reject(new Error('No user gesture')));

    const fsBtn = compiled.querySelector('.fullscreen-btn') as HTMLButtonElement;
    expect(fsBtn).toBeTruthy();

    fsBtn.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.isFullscreen()).toBeTrue();
    expect(component.isFallbackFullscreen()).toBeTrue();
    expect(wrapper.classList.contains('is-fallback-fullscreen')).toBeTrue();
    expect(fsBtn.getAttribute('aria-pressed')).toBe('true');
    expect(fsBtn.textContent?.trim()).toBe('fullscreen_exit');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();

    expect(component.isFullscreen()).toBeFalse();
    expect(component.isFallbackFullscreen()).toBeFalse();
    expect(wrapper.classList.contains('is-fallback-fullscreen')).toBeFalse();
    expect(fsBtn.getAttribute('aria-pressed')).toBe('false');
    expect(fsBtn.textContent?.trim()).toBe('fullscreen');
  });
});
