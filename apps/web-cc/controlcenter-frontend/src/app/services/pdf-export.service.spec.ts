import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { jsPDF } from 'jspdf';
import { PdfExportService } from './pdf-export.service';
import { EmergencyProtocol } from './emergency.service';

describe('PdfExportService', () => {
  let service: PdfExportService;

  const mockProtocol: EmergencyProtocol = {
    id: 42,
    emergencyId: 105,
    type: 'Verkehrsunfall',
    callerName: 'Erika Musterfrau',
    callerType: 'Zeuge',
    callbackNumber: '+43 664 1234567',
    address: 'Kärntner Straße 5, 1010 Wien',
    injuredCount: 3,
    description: 'Kollision zweier PKW an Kreuzung, Airbags ausgelöst',
    dispatcherName: 'Disponent Leitstelle 1',
    date: '2026-10-26',
    time: '16:45',
    alarmedRD: true,
    alarmedNA: true,
    alarmedPol: true,
    alarmedFW: false,
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), PdfExportService],
    });
    service = TestBed.inject(PdfExportService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should generate PDF without throwing errors (Issue 97)', async () => {
    await expectAsync(
      service.exportProtocol(mockProtocol, {
        emergencyId: 105,
        startedAt: '2026-10-26T16:40:00Z',
        endedAt: '2026-10-26T17:15:00Z',
        status: 'Beendet',
      }),
    ).toBeResolved();
  });

  it('should handle empty or minimal protocol gracefully', async () => {
    const minimalProtocol: EmergencyProtocol = {
      type: '',
      callerName: '',
      callerType: '',
      callbackNumber: '',
      address: '',
      injuredCount: '',
      description: '',
      dispatcherName: '',
      date: '',
      time: '',
      alarmedRD: false,
      alarmedNA: false,
      alarmedPol: false,
      alarmedFW: false,
    };

    await expectAsync(service.exportProtocol(minimalProtocol)).toBeResolved();
  });

  it('should register NotoSans UTF-8 fonts and export Balkan/Turkish characters cleanly (F44)', async () => {
    const originalCreate = (service as unknown as { createDocument: () => jsPDF }).createDocument.bind(service);
    let addFontSpy!: jasmine.Spy<(...args: unknown[]) => unknown>;
    let setFontSpy!: jasmine.Spy;
    let saveSpy!: jasmine.Spy;

    spyOn(service as unknown as { createDocument: () => jsPDF }, 'createDocument').and.callFake(() => {
      const doc = originalCreate();
      addFontSpy = spyOn(doc, 'addFont').and.callThrough() as unknown as jasmine.Spy<
        (...args: unknown[]) => unknown
      >;
      setFontSpy = spyOn(doc, 'setFont').and.callThrough();
      saveSpy = spyOn(doc, 'save').and.stub();
      return doc;
    });

    const utf8Protocol: EmergencyProtocol = {
      ...mockProtocol,
      callerName: 'Luka Božić / Mehmet Yılmaz',
      dispatcherName: 'Dr. Šimunović-Çelik',
      address: 'Đorđa Jovanovića 12, Wien',
    };

    await service.exportProtocol(utf8Protocol, {
      emergencyId: 105,
      startedAt: '2026-10-26T16:40:00Z',
      endedAt: '2026-10-26T17:15:00Z',
      status: 'Beendet',
    });

    expect(addFontSpy).toHaveBeenCalledWith('NotoSans-Regular.ttf', 'NotoSans', 'normal');
    expect(addFontSpy).toHaveBeenCalledWith('NotoSans-Bold.ttf', 'NotoSans', 'bold');
    expect(setFontSpy).toHaveBeenCalledWith('NotoSans', 'normal');
    expect(saveSpy).toHaveBeenCalledWith('Protokoll_105_2026-10-26.pdf');
  });

  it('should use local date rather than UTC date for PDF filenames after midnight (F44)', async () => {
    const originalCreate = (service as unknown as { createDocument: () => jsPDF }).createDocument.bind(service);
    const savedNames: string[] = [];
    spyOn(service as unknown as { createDocument: () => jsPDF }, 'createDocument').and.callFake(() => {
      const doc = originalCreate();
      (spyOn(doc, 'save') as jasmine.Spy).and.callFake((name?: string) => {
        if (name) savedNames.push(name);
        return doc;
      });
      return doc;
    });

    const localMidnight = new Date(2026, 4, 15, 0, 30, 0); // 15.05.2026 00:30 local
    jasmine.clock().install();
    jasmine.clock().mockDate(localMidnight);

    try {
      const noDateProtocol: EmergencyProtocol = { ...mockProtocol, date: '' };
      await service.exportProtocol(noDateProtocol, { emergencyId: 77 });
      expect(savedNames[0]).toBe('Protokoll_77_2026-05-15.pdf');

      await service.exportMultipleProtocols([
        { protocol: noDateProtocol, meta: { emergencyId: 77 } },
        { protocol: noDateProtocol, meta: { emergencyId: 78 } },
      ]);
      expect(savedNames[1]).toBe('Protokolle_Export_2026-05-15_2x.pdf');
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('should reflect active, completed, and archived status in timeline row 3 (F44)', async () => {
    const originalCreate = (service as unknown as { createDocument: () => jsPDF }).createDocument.bind(service);
    let capturedTexts: string[] = [];
    spyOn(service as unknown as { createDocument: () => jsPDF }, 'createDocument').and.callFake(() => {
      const doc = originalCreate();
      capturedTexts = [];
      const origText = doc.text.bind(doc);
      (spyOn(doc, 'text') as jasmine.Spy).and.callFake((text: string | string[], x: number, y: number, opts?: unknown) => {
        if (Array.isArray(text)) {
          capturedTexts.push(...text);
        } else {
          capturedTexts.push(String(text));
        }
        return origText(text, x, y, opts as never);
      });
      spyOn(doc, 'save').and.stub();
      return doc;
    });

    await service.exportProtocol(mockProtocol, {
      emergencyId: 201,
      startedAt: '2026-10-26T16:40:00Z',
      endedAt: null,
      status: 'Aktiv',
      isArchived: false,
    });
    expect(capturedTexts.some((t) => t.includes('Einsatz zum Exportzeitpunkt noch aktiv'))).toBeTrue();

    await service.exportProtocol(mockProtocol, {
      emergencyId: 202,
      startedAt: '2026-10-26T16:40:00Z',
      endedAt: '2026-10-26T17:15:00Z',
      status: 'Beendet',
      isArchived: false,
    });
    expect(capturedTexts.some((t) => t.includes('Einsatz beendet'))).toBeTrue();
    expect(capturedTexts.some((t) => t.includes('Einsatz beendet & archiviert'))).toBeFalse();

    await service.exportProtocol(mockProtocol, {
      emergencyId: 203,
      startedAt: '2026-10-26T16:40:00Z',
      endedAt: '2026-10-26T17:15:00Z',
      status: 'Archiviert',
      isArchived: true,
    });
    expect(capturedTexts.some((t) => t.includes('Einsatz beendet & archiviert'))).toBeTrue();
  });

  it('should handle long descriptions across multiple pages without colliding with the footer (F44)', async () => {
    const originalCreate = (service as unknown as { createDocument: () => jsPDF }).createDocument.bind(service);
    let capturedDoc: jsPDF | null = null;
    spyOn(service as unknown as { createDocument: () => jsPDF }, 'createDocument').and.callFake(() => {
      const doc = originalCreate();
      capturedDoc = doc;
      spyOn(doc, 'save').and.stub();
      return doc;
    });

    const longProtocol: EmergencyProtocol = {
      ...mockProtocol,
      description: Array.from({ length: 65 }, (_, idx) => `Zeile ${idx + 1}: Ausführliche Lagebeschreibung.`).join('\n'),
    };

    await expectAsync(service.exportProtocol(longProtocol, { emergencyId: 300 })).toBeResolved();
    expect(capturedDoc).not.toBeNull();
    expect((capturedDoc!.internal as unknown as { getNumberOfPages: () => number }).getNumberOfPages()).toBeGreaterThan(1);
  });
});
