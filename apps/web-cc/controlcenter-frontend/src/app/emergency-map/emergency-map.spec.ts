import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { EmergencyMap } from './emergency-map';

describe('EmergencyMap', () => {
  let component: EmergencyMap;
  let fixture: ComponentFixture<EmergencyMap>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EmergencyMap],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    fixture = TestBed.createComponent(EmergencyMap);
    component = fixture.componentInstance;

    fixture.componentRef.setInput(
      'rawMapUrl',
      'https://maps.google.com/maps?q=48.2082,16.3738&z=16&output=embed',
    );
    fixture.componentRef.setInput('displayAddress', 'Stephansplatz 1, 1010 Wien');
    fixture.componentRef.setInput('formattedCoordinates', '48.20820° N, 16.37380° E');
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('should open a direct pop-out window without orientation toggle, copy address, sync location, and close cleanly (#168)', async () => {
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.map-modal-backdrop')).toBeNull();

    const popoutDoc = document.implementation.createHTMLDocument('MapPopout');
    const listeners: Record<string, Array<() => void>> = {};
    const popoutEvents: boolean[] = [];
    const sub = component.popoutChange.subscribe((val) => popoutEvents.push(val));

    const writeTextSpy = jasmine.createSpy('writeText').and.returnValue(Promise.resolve());
    let isPopupClosed = false;
    const mockPopup = {
      document: popoutDoc,
      navigator: { clipboard: { writeText: writeTextSpy } },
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
    component.openMapPopout();
    fixture.detectChanges();

    expect(openSpy).toHaveBeenCalledWith(
      '',
      'rg-emergency-map-popout',
      jasmine.stringMatching(/width=960,height=640/),
    );
    expect(component.isPoppedOut()).toBeTrue();
    expect(popoutEvents).toEqual([true]);
    expect(popoutDoc.querySelector('.popout-topbar')).toBeTruthy();
    expect(popoutDoc.querySelector('.popout-orient-segment')).toBeNull();

    const popoutIframe = popoutDoc.querySelector('.popout-map-frame') as HTMLIFrameElement;
    expect(popoutIframe).toBeTruthy();
    expect(popoutIframe.getAttribute('title')).toBe('Einsatzort auf Google Maps');
    expect(popoutIframe.getAttribute('src')).toContain('q=48.2082,16.3738');
    expect(popoutDoc.querySelector('.popout-caller')?.textContent).toBe('Stephansplatz 1, 1010 Wien');

    // Copy address button inside pop-out topbar copies current address
    const copyBtn = popoutDoc.querySelector('.popout-copy-btn') as HTMLButtonElement;
    expect(copyBtn).toBeTruthy();
    copyBtn.click();
    await Promise.resolve();
    expect(writeTextSpy).toHaveBeenCalledWith('Stephansplatz 1, 1010 Wien');
    expect(copyBtn.classList.contains('copied')).toBeTrue();
    expect(copyBtn.textContent).toBe('Adresse kopiert');

    // Live location & address update syncs into pop-out window
    fixture.componentRef.setInput(
      'rawMapUrl',
      'https://maps.google.com/maps?q=47.0707,15.4395&z=16&output=embed',
    );
    fixture.componentRef.setInput('displayAddress', 'Hauptplatz 1, 8010 Graz');
    fixture.detectChanges();

    expect(popoutIframe.getAttribute('src')).toContain('q=47.0707,15.4395');
    expect(popoutDoc.querySelector('.popout-caller')?.textContent).toBe('Hauptplatz 1, 8010 Graz');

    // Closing via topbar button closes pop-out and emits popoutChange(false)
    const closeBtn = popoutDoc.querySelector('.popout-return-btn') as HTMLButtonElement;
    expect(closeBtn).toBeTruthy();
    closeBtn.click();
    fixture.detectChanges();

    expect((mockPopup as any).close).toHaveBeenCalled();
    expect(component.isPoppedOut()).toBeFalse();
    expect(popoutEvents).toEqual([true, false]);

    // External close via beforeunload emits popoutChange(false)
    isPopupClosed = false;
    component.openMapPopout();
    fixture.detectChanges();
    expect(component.isPoppedOut()).toBeTrue();

    listeners['beforeunload']?.forEach((cb) => cb());
    fixture.detectChanges();
    expect(component.isPoppedOut()).toBeFalse();
    expect(popoutEvents).toEqual([true, false, true, false]);

    sub.unsubscribe();
  });

  it('should set popoutBlocked when browser blocks window.open (#168)', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    spyOn(window, 'open').and.returnValue(null);

    component.openMapPopout();
    fixture.detectChanges();

    expect(component.isPoppedOut()).toBeFalse();
    expect(component.popoutBlocked()).toBeTrue();
    expect(compiled.querySelector('.popout-blocked-toast')).toBeTruthy();
  });
});
