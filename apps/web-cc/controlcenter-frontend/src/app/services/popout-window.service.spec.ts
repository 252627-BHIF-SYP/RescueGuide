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

    popoutDoc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect((mockPopup as any).close).toHaveBeenCalledTimes(1);

    document.documentElement.style.removeProperty('--rg-primary');
  });
});
