import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { EmergencyPage } from './emergency-page';
import { SignalingService } from '../services/signaling.service';
import { of } from 'rxjs';

describe('EmergencyPage', () => {
  let component: EmergencyPage;
  let fixture: ComponentFixture<EmergencyPage>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EmergencyPage],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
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

    fixture = TestBed.createComponent(EmergencyPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('should render symmetric 3-zone header with logo, integrated location pill, mode switcher, timer, and end button (#157)', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const header = compiled.querySelector('.page-header-bar');
    expect(header).toBeTruthy();
    expect(header?.querySelector('.header-left .header-brand-logo')).toBeTruthy();
    expect(header?.querySelector('.header-left .compact-loc-pill')).toBeTruthy();
    expect(header?.querySelector('.header-text-group')).toBeNull();
    expect(header?.querySelector('.header-location-center')).toBeNull();
    expect(header?.querySelector('.header-mode-switcher')).toBeTruthy();
    expect(header?.querySelector('.header-right .timer-box')).toBeTruthy();
    expect(header?.querySelector('.header-right .btn-end-call')).toBeTruthy();
  });

  it('should place the mode switcher in the main header bar instead of workspace-nav-header (#158)', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const header = compiled.querySelector('.page-header-bar');
    expect(header?.querySelector('.header-mode-switcher .workspace-switcher-capsule')).toBeTruthy();
    expect(compiled.querySelector('.workspace-nav-header')).toBeNull();
  });

  it('should switch between Protokoll and Maßnahmen senden tabs reliably from header (#158)', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const checklistTab = compiled.querySelector('#tab-checklist') as HTMLButtonElement;
    const plansTab = compiled.querySelector('#tab-plans') as HTMLButtonElement;
    const checklistPanel = compiled.querySelector('#tab-panel-checklist') as HTMLElement;
    const plansPanel = compiled.querySelector('#tab-panel-plans') as HTMLElement;

    expect(component.activeTab).toBe('checklist');
    expect(checklistTab.getAttribute('aria-selected')).toBe('true');
    expect(plansTab.getAttribute('aria-selected')).toBe('false');
    expect(checklistPanel.classList.contains('tab-hidden')).toBeFalse();
    expect(plansPanel.classList.contains('tab-hidden')).toBeTrue();

    plansTab.click();
    fixture.detectChanges();

    expect(component.activeTab).toBe('plans');
    expect(plansTab.getAttribute('aria-selected')).toBe('true');
    expect(checklistTab.getAttribute('aria-selected')).toBe('false');
    expect(checklistPanel.classList.contains('tab-hidden')).toBeTrue();
    expect(plansPanel.classList.contains('tab-hidden')).toBeFalse();

    checklistTab.click();
    fixture.detectChanges();

    expect(component.activeTab).toBe('checklist');
    expect(checklistPanel.classList.contains('tab-hidden')).toBeFalse();
    expect(plansPanel.classList.contains('tab-hidden')).toBeTrue();
  });

  it('should track video layout state on header bar so mode switcher aligns over workspace', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const header = compiled.querySelector('.page-header-bar');
    expect(header).toBeTruthy();
    expect(header?.classList.contains('video-landscape')).toBeFalse();
    expect(header?.classList.contains('video-popped-out')).toBeFalse();

    component.onVideoOrientationChange('landscape');
    fixture.detectChanges();
    expect(header?.classList.contains('video-landscape')).toBeTrue();

    component.onVideoPopoutChange(true);
    fixture.detectChanges();
    expect(header?.classList.contains('video-popped-out')).toBeTrue();

    component.onVideoPopoutChange(false);
    component.onVideoOrientationChange('portrait');
    fixture.detectChanges();
    expect(header?.classList.contains('video-landscape')).toBeFalse();
    expect(header?.classList.contains('video-popped-out')).toBeFalse();
  });

  it('should not hijack Tab key for tab switching and should switch tabs with Alt+1 / Alt+2 (F4)', () => {
    expect(component.activeTab).toBe('checklist');

    const tabEv = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
    component.handleKeyboardEvent(tabEv);
    expect(tabEv.defaultPrevented).toBeFalse();
    expect(component.activeTab).toBe('checklist');

    const alt2Ev = new KeyboardEvent('keydown', { key: '2', altKey: true, cancelable: true });
    component.handleKeyboardEvent(alt2Ev);
    expect(alt2Ev.defaultPrevented).toBeTrue();
    expect(component.activeTab).toBe('plans');

    const alt1Ev = new KeyboardEvent('keydown', { key: '1', altKey: true, cancelable: true });
    component.handleKeyboardEvent(alt1Ev);
    expect(alt1Ev.defaultPrevented).toBeTrue();
    expect(component.activeTab).toBe('checklist');
  });

  it('should keep post-emergency review open on backdrop click and ask confirmation on close button (F2)', () => {
    component.isPostEmergencyReview.set(true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const backdrop = compiled.querySelector('.modal-backdrop') as HTMLElement;
    expect(backdrop).toBeTruthy();
    backdrop.click();
    fixture.detectChanges();
    expect(component.isPostEmergencyReview()).toBeTrue();
    expect(component.showReviewExitConfirm()).toBeFalse();

    const closeBtn = compiled.querySelector('.protocol-modal .btn-close-modal') as HTMLButtonElement;
    component.hasUnsavedChanges.set(true);
    closeBtn.click();
    fixture.detectChanges();
    expect(component.isPostEmergencyReview()).toBeTrue();
    expect(component.showReviewExitConfirm()).toBeTrue();
  });

  it('should open map pop-out directly from header Karte button without modal and close cleanly (#168)', () => {
    (component as any).applyLocation({ userId: 'u1', latitude: 48.2082, longitude: 16.3738 });
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const mapBtn = compiled.querySelector('.loc-map-toggle') as HTMLButtonElement;
    expect(mapBtn).toBeTruthy();
    expect(mapBtn.disabled).toBeFalse();

    const popoutDoc = document.implementation.createHTMLDocument('MapPopout');
    const listeners: Record<string, Array<() => void>> = {};
    let isPopupClosed = false;
    const mockPopup = {
      document: popoutDoc,
      get closed() {
        return isPopupClosed;
      },
      focus: jasmine.createSpy('focus'),
      close: jasmine.createSpy('close').and.callFake(() => {
        isPopupClosed = true;
      }),
      addEventListener: jasmine.createSpy('addEventListener').and.callFake((ev: string, cb: () => void) => {
        listeners[ev] = listeners[ev] ?? [];
        listeners[ev].push(cb);
      }),
    } as unknown as Window;

    const openSpy = spyOn(window, 'open').and.returnValue(mockPopup);
    mapBtn.click();
    fixture.detectChanges();

    expect(openSpy).toHaveBeenCalled();
    expect(compiled.querySelector('.map-modal-backdrop')).toBeNull();
    expect(component.isMapPoppedOut()).toBeTrue();
    expect(compiled.querySelector('.loc-map-popout-group')).toBeTruthy();
    expect(compiled.querySelector('.loc-map-return-btn mat-icon')?.textContent?.trim()).toBe('close_fullscreen');
    expect(compiled.querySelector('.loc-map-toggle.is-popped-out')?.textContent).toContain('Karte extern');

    // Clicking close_fullscreen in header closes pop-out cleanly without opening a modal
    const headerCloseBtn = compiled.querySelector('.loc-map-return-btn') as HTMLButtonElement;
    headerCloseBtn.click();
    fixture.detectChanges();

    expect((mockPopup as any).close).toHaveBeenCalled();
    expect(component.isMapPoppedOut()).toBeFalse();
    expect(compiled.querySelector('.map-modal-backdrop')).toBeNull();
    expect(compiled.querySelector('.loc-map-toggle')?.textContent).toContain('Karte');
  });

  it('should close an open map pop-out window when ending the emergency call (#168)', () => {
    (component as any).applyLocation({ userId: 'u1', latitude: 48.2082, longitude: 16.3738 });
    fixture.detectChanges();

    const popoutDoc = document.implementation.createHTMLDocument('MapPopout');
    let isPopupClosed = false;
    const mockPopup = {
      document: popoutDoc,
      get closed() {
        return isPopupClosed;
      },
      focus: jasmine.createSpy('focus'),
      close: jasmine.createSpy('close').and.callFake(() => {
        isPopupClosed = true;
      }),
      addEventListener: jasmine.createSpy('addEventListener'),
    } as unknown as Window;

    spyOn(window, 'open').and.returnValue(mockPopup);
    (fixture.nativeElement.querySelector('.loc-map-toggle') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(component.isMapPoppedOut()).toBeTrue();

    component.endCall();
    fixture.detectChanges();

    expect((mockPopup as any).close).toHaveBeenCalled();
    expect(component.isMapPoppedOut()).toBeFalse();
  });

  it('should place role="alertdialog" on confirm-modal-card and style review exit primary banner (F5, F10)', () => {
    component.showEndConfirm.set(true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const confirmBackdrop = compiled.querySelector('.confirm-modal-backdrop') as HTMLElement;
    const confirmCard = compiled.querySelector('.confirm-modal-card') as HTMLElement;
    expect(confirmBackdrop.getAttribute('role')).toBeNull();
    expect(confirmCard.getAttribute('role')).toBe('alertdialog');

    component.showEndConfirm.set(false);
    component.isPostEmergencyReview.set(true);
    component.showReviewExitConfirm.set(true);
    fixture.detectChanges();

    expect(compiled.querySelector('.rg-confirm-banner--primary .rg-confirm-primary')).toBeTruthy();
  });

  it('should ignore Escape key when an incoming alarm overlay is active (F2)', () => {
    component.showEndConfirm.set(true);
    fixture.detectChanges();

    const alarmOverlay = document.createElement('div');
    alarmOverlay.className = 'alarm-overlay';
    document.body.appendChild(alarmOverlay);

    try {
      const escEv = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      component.handleKeyboardEvent(escEv);
      expect(component.showEndConfirm()).toBeTrue();
    } finally {
      alarmOverlay.remove();
    }
  });

  it('should switch workspace tabs via ArrowRight and ArrowLeft keys on tablist (F19)', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const tablist = compiled.querySelector('.workspace-switcher-capsule') as HTMLElement;
    expect(component.activeTab).toBe('checklist');

    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));
    fixture.detectChanges();
    expect(component.activeTab).toBe('plans');

    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', cancelable: true }));
    fixture.detectChanges();
    expect(component.activeTab).toBe('checklist');
  });

  it('should finish review directly when requestCloseReview is called without unsaved changes (Critique #4)', () => {
    const exitSpy = spyOn(component, 'finishReviewAndExit');
    component.hasUnsavedChanges.set(false);
    component.showReviewExitConfirm.set(false);

    component.requestCloseReview();

    expect(exitSpy).toHaveBeenCalledTimes(1);
    expect(component.showReviewExitConfirm()).toBeFalse();
  });

  it('should prompt exit confirmation when requestCloseReview is called with unsaved changes (Critique #4)', () => {
    const exitSpy = spyOn(component, 'finishReviewAndExit');
    component.hasUnsavedChanges.set(true);
    component.showReviewExitConfirm.set(false);

    component.requestCloseReview();

    expect(exitSpy).not.toHaveBeenCalled();
    expect(component.showReviewExitConfirm()).toBeTrue();
  });

  it('should not mark copiedCoords true when clipboard fails and show role="alert" (F7)', async () => {
    (component as any).applyLocation({ userId: 'u1', latitude: 48.2082, longitude: 16.3738 });
    fixture.detectChanges();

    spyOn(navigator.clipboard, 'writeText').and.returnValue(Promise.reject(new Error('denied')));
    spyOn(document, 'execCommand').and.returnValue(false);

    component.copyCoordinates();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(component.copiedCoords()).toBeFalse();
    expect(component.copyCoordsError()).toBeTruthy();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.loc-copy-error-chip[role="alert"]')).toBeTruthy();
  });

  it('should stop location polling on endCall and never adopt unscoped locations without callerId (F8)', () => {
    const getLocationsSpy = spyOn(component.locationService, 'getLocations').and.returnValue(
      of([{ userId: 'other-caller', latitude: 47.0, longitude: 15.0 }]),
    );

    component.emergencyService.activeCallerId.set(null);
    component.fetchLatestLocation();
    expect(getLocationsSpy).not.toHaveBeenCalled();
    expect(component.lastLocation()).toBeNull();

    component.emergencyService.activeCallerId.set('caller-42');
    component.fetchLatestLocation();
    expect(getLocationsSpy).toHaveBeenCalled();
    // Unmatched userId must not overwrite location
    expect(component.lastLocation()).toBeNull();

    component.endCall();
    expect((component as any).pollingInterval).toBeUndefined();
    getLocationsSpy.calls.reset();
    component.emergencyService.activeCallerId.set('caller-42');
    component.fetchLatestLocation();
    expect(getLocationsSpy).not.toHaveBeenCalled();
  });

  it('should explain why disabled Karte button is inactive while waiting for GPS (F25)', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const mapBtn = compiled.querySelector('.loc-map-toggle') as HTMLButtonElement;
    const wrap = compiled.querySelector('.loc-map-toggle-wrap') as HTMLElement;

    expect(mapBtn.disabled).toBeTrue();
    expect(wrap.getAttribute('title')).toContain('Warte auf GPS');
    expect(mapBtn.getAttribute('aria-label')).toContain('warte auf GPS');
  });

  it('should display live status indicators on Monitor 1 video dock strip and document video shortcuts (F7, F9)', () => {
    component.onVideoPopoutChange(true);
    component.onVideoStatusChange({
      connectionState: 'live',
      badgeLabel: 'LIVE',
      isRemoteMuted: true,
      remoteAudioBlocked: false,
      isMicMuted: false,
      hasLocalMic: false,
      hasError: true,
      hasIncoming: false,
    });
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const dockStrip = compiled.querySelector('.video-dock-strip') as HTMLElement;
    expect(dockStrip).toBeTruthy();
    expect(dockStrip.querySelector('.dock-status-pill')?.textContent?.trim()).toBe('LIVE');
    expect(dockStrip.querySelector('.dock-indicator.is-danger')).toBeTruthy();
    expect(dockStrip.querySelector('.dock-indicator.is-warning')).toBeTruthy();

    component.toggleShortcutsHelp();
    fixture.detectChanges();
    const popover = compiled.querySelector('#header-shortcuts-popover') as HTMLElement;
    expect(popover.textContent).toContain('Live-Video-Fenster');
    expect(popover.textContent).toContain('Video 90° drehen');
  });
});
