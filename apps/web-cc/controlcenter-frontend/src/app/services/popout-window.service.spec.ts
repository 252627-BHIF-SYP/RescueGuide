import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { PopoutWindowService } from './popout-window.service';

describe('PopoutWindowService', () => {
  let service: PopoutWindowService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection()],
    });
    service = TestBed.inject(PopoutWindowService);
  });

  it('should return null when window.open is blocked', () => {
    spyOn(window, 'open').and.returnValue(null);
    const onClose = jasmine.createSpy('onClose');

    const handle = service.openPopout({
      windowName: 'rg-test-popout',
      features: 'popup=yes,width=640,height=480',
      title: 'Test Popout',
      headingText: 'Test Heading',
      onClose,
    });

    expect(handle).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('should build semantic document with lang="de", bridged tokens, and close on Escape (F30)', () => {
    document.documentElement.style.setProperty('--rg-primary', 'rgb(35, 83, 161)');
    const popoutDoc = document.implementation.createHTMLDocument('PopoutTest');
    let isClosed = false;
    const mockPopup = {
      document: popoutDoc,
      get closed() {
        return isClosed;
      },
      focus: jasmine.createSpy('focus'),
      close: jasmine.createSpy('close').and.callFake(() => {
        isClosed = true;
      }),
      addEventListener: jasmine.createSpy('addEventListener'),
      removeEventListener: jasmine.createSpy('removeEventListener'),
    } as unknown as Window;

    spyOn(window, 'open').and.returnValue(mockPopup);
    const onClose = jasmine.createSpy('onClose');

    const handle = service.openPopout({
      windowName: 'rg-test-popout',
      features: 'popup=yes,width=640,height=480',
      title: 'RescueGuide+ – Test',
      headingText: 'Live-Video',
      extraCss: '.custom-test { color: red; }',
      onClose,
    });

    expect(handle).toBeTruthy();
    expect(popoutDoc.documentElement.lang).toBe('de');
    expect(popoutDoc.title).toBe('RescueGuide+ – Test');
    expect(popoutDoc.querySelector('header.popout-topbar')).toBeTruthy();
    expect(popoutDoc.querySelector('.popout-header-left .popout-brand-logo')).toBeTruthy();
    expect(popoutDoc.querySelector('.popout-header-left.popout-title-group')).toBeTruthy();
    expect(popoutDoc.querySelector('header.popout-topbar > .popout-controls')).toBeTruthy();
    expect(popoutDoc.querySelector('header.popout-topbar > .popout-header-actions')).toBeTruthy();
    expect(popoutDoc.querySelector('h1.popout-heading')?.textContent).toBe('Live-Video');
    expect(popoutDoc.querySelector('main.popout-stage')).toBeTruthy();

    const styleText = popoutDoc.head.querySelector('style')?.textContent ?? '';
    expect(styleText).toContain('--rg-primary: rgb(35, 83, 161)');
    expect(styleText).toContain('--rg-popout-header: var(--rg-surface');
    expect(styleText).toContain('border-top: 3px solid var(--rg-primary');
    expect(styleText).toContain('min-height: 36px');
    expect(styleText).toContain('.custom-test { color: red; }');
    expect(popoutDoc.head.querySelector('link[rel="stylesheet"][href*="Roboto"]')).toBeTruthy();

    popoutDoc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect((mockPopup as any).close).toHaveBeenCalledTimes(1);

    document.documentElement.style.removeProperty('--rg-primary');
  });

  it('should support compactHeader, showBrandLogo=false, closeOnEscape=false, and async shellUrl ready callback', () => {
    const popoutDoc = document.implementation.createHTMLDocument('CompactPopout');
    let isClosed = false;
    const mockPopup = {
      document: popoutDoc,
      location: { href: 'about:blank' },
      get closed() {
        return isClosed;
      },
      focus: jasmine.createSpy('focus'),
      close: jasmine.createSpy('close').and.callFake(() => {
        isClosed = true;
      }),
      addEventListener: jasmine.createSpy('addEventListener'),
      removeEventListener: jasmine.createSpy('removeEventListener'),
    } as unknown as Window;

    const openSpy = spyOn(window, 'open').and.returnValue(mockPopup);
    const onClose = jasmine.createSpy('onClose');
    const onReady = jasmine.createSpy('onReady');

    const handle = service.openPopout({
      windowName: 'rg-compact-popout',
      features: 'popup=yes,width=460,height=800',
      title: 'RescueGuide+ – Live-Video',
      headingText: 'Live-Video',
      shellUrl: 'popout.html',
      showBrandLogo: false,
      compactHeader: true,
      closeOnEscape: false,
      onReady,
      onClose,
    });

    expect(openSpy).toHaveBeenCalledWith(
      'popout.html',
      'rg-compact-popout',
      'popup=yes,width=460,height=800',
    );
    expect(handle).toBeTruthy();
    expect(onReady).not.toHaveBeenCalled();

    // Simulate popout.html shell load callback
    (window as unknown as { __rgPopoutReady: (name: string, win: Window) => void }).__rgPopoutReady(
      'rg-compact-popout',
      mockPopup,
    );

    expect(onReady).toHaveBeenCalledWith(handle!);
    expect(popoutDoc.querySelector('header.popout-topbar.is-compact')).toBeTruthy();
    expect(popoutDoc.querySelector('.popout-brand-logo')).toBeNull();
    expect(popoutDoc.querySelector('h1.popout-heading')?.textContent).toBe('Live-Video');
    expect(popoutDoc.head.querySelector('link[rel="stylesheet"][href*="Roboto"]')).toBeTruthy();

    // Escape must NOT close when closeOnEscape is false
    popoutDoc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(onClose).not.toHaveBeenCalled();
    expect((mockPopup as any).close).not.toHaveBeenCalled();

    handle!.close();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect((mockPopup as any).close).toHaveBeenCalledTimes(1);
  });
});
