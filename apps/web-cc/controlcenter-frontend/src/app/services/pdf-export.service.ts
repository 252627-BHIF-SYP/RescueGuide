import { Injectable } from '@angular/core';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { EmergencyProtocol } from './emergency.service';
import { parseInstructionHistory } from './instruction-flow.service';

export interface PdfExportMetadata {
  emergencyId?: number | string | null;
  startedAt?: string | Date | null;
  endedAt?: string | Date | null;
  status?: string | null;
  isArchived?: boolean;
}

interface EmbeddedPdfFonts {
  regular: string;
  bold: string;
}

@Injectable({
  providedIn: 'root',
})
export class PdfExportService {
  private cachedFontsPromise?: Promise<EmbeddedPdfFonts | null>;

  /**
   * Generiert und lädt das offizielle PDF-Einsatzprotokoll herunter.
   * Dateiname: Protokoll_<NotfallID>_<Datum>.pdf
   */
  async exportProtocol(protocol: EmergencyProtocol, meta?: PdfExportMetadata): Promise<void> {
    const doc = this.createDocument();

    const emergencyId = meta?.emergencyId || protocol.emergencyId || protocol.id || 'Einsatz';
    const rawDate = protocol.date || this.formatLocalDate(new Date());
    const safeDate = rawDate.replace(/[^0-9-]/g, '_');
    const fileName = `Protokoll_${emergencyId}_${safeDate}.pdf`;

    const [logoImg, fonts] = await Promise.all([this.tryLoadLogo(), this.loadEmbeddedFonts()]);
    const fontName = this.applyPdfFont(doc, fonts);
    const printedAt = new Date().toLocaleString('de-AT', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

    this.renderProtocolPages(doc, protocol, meta, logoImg, printedAt, fontName);
    this.renderFooters(doc, fontName);
    doc.save(fileName);
  }

  /**
   * Generiert ein gemeinsames PDF-Dokument für mehrere ausgewählte Einsatzprotokolle.
   */
  async exportMultipleProtocols(
    items: Array<{ protocol: EmergencyProtocol; meta?: PdfExportMetadata }>,
  ): Promise<void> {
    if (items.length === 0) return;
    if (items.length === 1) {
      return this.exportProtocol(items[0].protocol, items[0].meta);
    }

    const doc = this.createDocument();

    const [logoImg, fonts] = await Promise.all([this.tryLoadLogo(), this.loadEmbeddedFonts()]);
    const fontName = this.applyPdfFont(doc, fonts);
    const printedAt = new Date().toLocaleString('de-AT', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

    items.forEach((item, index) => {
      if (index > 0) {
        doc.addPage();
      }
      this.renderProtocolPages(doc, item.protocol, item.meta, logoImg, printedAt, fontName);
    });

    this.renderFooters(doc, fontName);
    const todayLocal = this.formatLocalDate(new Date());
    doc.save(`Protokolle_Export_${todayLocal}_${items.length}x.pdf`);
  }

  private createDocument(): jsPDF {
    return new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });
  }

  private formatLocalDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private async loadEmbeddedFonts(): Promise<EmbeddedPdfFonts | null> {
    if (!this.cachedFontsPromise) {
      this.cachedFontsPromise = (async () => {
        try {
          const [regular, bold] = await Promise.all([
            this.fetchFontAsBase64('assets/fonts/NotoSans-Regular.ttf'),
            this.fetchFontAsBase64('assets/fonts/NotoSans-Bold.ttf'),
          ]);
          return { regular, bold };
        } catch {
          return null;
        }
      })();
    }
    return this.cachedFontsPromise;
  }

  private async fetchFontAsBase64(url: string): Promise<string> {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Font fetch failed (${response.status}): ${url}`);
    }
    const buffer = await response.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const isTtf =
      bytes.length >= 4 &&
      ((bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0) ||
        (bytes[0] === 0x4f && bytes[1] === 0x54 && bytes[2] === 0x54 && bytes[3] === 0x4f));
    if (!isTtf) {
      throw new Error(`Invalid TTF/OTF font binary: ${url}`);
    }
    return this.uint8ArrayToBase64(bytes);
  }

  private uint8ArrayToBase64(bytes: Uint8Array): string {
    const chunkSize = 8192;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const chunk = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode(...chunk);
    }
    return btoa(binary);
  }

  private applyPdfFont(doc: jsPDF, fonts: EmbeddedPdfFonts | null): string {
    if (!fonts) {
      doc.setFont('helvetica', 'normal');
      return 'helvetica';
    }
    doc.addFileToVFS('NotoSans-Regular.ttf', fonts.regular);
    doc.addFont('NotoSans-Regular.ttf', 'NotoSans', 'normal');
    doc.addFileToVFS('NotoSans-Bold.ttf', fonts.bold);
    doc.addFont('NotoSans-Bold.ttf', 'NotoSans', 'bold');
    doc.setFont('NotoSans', 'normal');
    return 'NotoSans';
  }

  private async tryLoadLogo(): Promise<HTMLImageElement | null> {
    try {
      return await this.loadImage('/assets/logo.png');
    } catch {
      return null;
    }
  }

  private renderProtocolPages(
    doc: jsPDF,
    protocol: EmergencyProtocol,
    meta: PdfExportMetadata | undefined,
    logoImg: HTMLImageElement | null,
    printedAt: string,
    fontName: string,
  ): void {
    const emergencyId = meta?.emergencyId || protocol.emergencyId || protocol.id || 'Einsatz';
    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 14;
    const tableMargin = { left: margin, right: margin, bottom: 18 };

    // Farben (RG+ Brand Identity)
    const primaryColor: [number, number, number] = [35, 83, 161]; // RG+ Royal Blue #2353a1
    const darkSlate: [number, number, number] = [30, 41, 59]; // #1e293b
    const mutedColor: [number, number, number] = [100, 116, 139]; // #64748b

    // Dekorativer Farbbalken ganz oben
    doc.setFillColor(...primaryColor);
    doc.rect(0, 0, pageWidth, 5, 'F');

    // Logo oder Fallback-Kopfbereich zeichnen
    if (logoImg) {
      doc.addImage(logoImg, 'PNG', margin, 10, 26, 26);
    } else {
      doc.setFillColor(238, 244, 252);
      doc.roundedRect(margin, 10, 24, 24, 3, 3, 'F');
      doc.setTextColor(...primaryColor);
      doc.setFont(fontName, 'bold');
      doc.setFontSize(14);
      doc.text('RG+', margin + 4, 24);
    }

    // Kopfzeilen-Titel & Systemname
    const titleX = margin + 30;
    doc.setTextColor(...darkSlate);
    doc.setFont(fontName, 'bold');
    doc.setFontSize(18);
    doc.text('RescueGuide Leitstelle', titleX, 17);

    doc.setFont(fontName, 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...mutedColor);
    doc.text('Integriertes Notfall- & Dispositions-Einsatzprotokoll', titleX, 23);

    // Rechtsbündige Dokument-Kennung
    const rightX = pageWidth - margin;
    doc.setFont(fontName, 'bold');
    doc.setFontSize(14);
    doc.setTextColor(...primaryColor);
    doc.text(`Einsatz #${emergencyId}`, rightX, 17, { align: 'right' });

    doc.setFont(fontName, 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...mutedColor);
    doc.text(`Exportiert: ${printedAt} Uhr`, rightX, 23, { align: 'right' });
    doc.text(`Status: ${meta?.status || 'Dokumentiert'}`, rightX, 28, { align: 'right' });

    // Trennlinie
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.5);
    doc.line(margin, 38, pageWidth - margin, 38);

    // ── STAMMDATEN ÜBERSICHT (Key-Value Grid via autoTable) ──
    const formatTimestamp = (ts?: string | Date | null): string => {
      if (!ts) return '–';
      try {
        const d = new Date(ts);
        if (isNaN(d.getTime())) return String(ts);
        return d.toLocaleString('de-AT', { dateStyle: 'medium', timeStyle: 'short' }) + ' Uhr';
      } catch {
        return String(ts);
      }
    };

    let startY = 43;

    // Sektion 1: Einsatz- & Ortsdaten (inkl. Datum, Uhrzeit, Art, Adresse, Verletzte)
    autoTable(doc, {
      startY: startY,
      theme: 'grid',
      head: [['1. EINSATZ-KERNINFORMATIONEN & ORT', 'ANGABEN']],
      body: [
        ['Einsatzart / Meldebild', protocol.type?.trim() || 'Nicht erfasst'],
        ['Einsatzadresse / Standort', protocol.address?.trim() || 'Nicht erfasst'],
        [
          'Datum & Uhrzeit des Notrufs',
          `${protocol.date || '–'} um ${protocol.time ? protocol.time + ' Uhr' : '–'}`,
        ],
        [
          'Anzahl der verletzten Personen',
          protocol.injuredCount !== '' &&
          protocol.injuredCount !== null &&
          protocol.injuredCount !== undefined
            ? String(protocol.injuredCount)
            : '0',
        ],
        ['Lagebeschreibung / Details', protocol.description?.trim() || 'Keine detaillierte Lagebeschreibung erfasst.'],
      ],
      headStyles: {
        fillColor: primaryColor,
        textColor: 255,
        font: fontName,
        fontStyle: 'bold',
        fontSize: 9,
      },
      styles: {
        font: fontName,
        fontSize: 8.5,
        cellPadding: 2.6,
        textColor: darkSlate,
        lineColor: [226, 232, 240],
      },
      columnStyles: {
        0: { fontStyle: 'bold', cellWidth: 62 },
        1: { cellWidth: 'auto' },
      },
      margin: tableMargin,
    });

    startY = (doc as any).lastAutoTable.finalY + 6;

    // Sektion 2: Anrufer & Disposition
    autoTable(doc, {
      startY: startY,
      theme: 'grid',
      head: [['2. ANRUFER & DISPOSITION', 'ANGABEN']],
      body: [
        ['Name des Anrufers', protocol.callerName?.trim() || 'Unbekannt'],
        ['Anrufer-Typ / Rolle', protocol.callerType?.trim() || 'Ersthelfer'],
        ['Rückrufnummer', protocol.callbackNumber?.trim() || 'Keine Angabe'],
        ['Zuständiger Disponent (Leitstelle)', protocol.dispatcherName?.trim() || '–'],
      ],
      headStyles: {
        fillColor: [71, 85, 105],
        textColor: 255,
        font: fontName,
        fontStyle: 'bold',
        fontSize: 9,
      },
      styles: {
        font: fontName,
        fontSize: 8.5,
        cellPadding: 2.6,
        textColor: darkSlate,
        lineColor: [226, 232, 240],
      },
      columnStyles: {
        0: { fontStyle: 'bold', cellWidth: 62 },
        1: { cellWidth: 'auto' },
      },
      margin: tableMargin,
    });

    startY = (doc as any).lastAutoTable.finalY + 6;

    // Sektion 3: Einsatzmittel-Alarmierung
    const alarmUnits: string[] = [];
    if (protocol.alarmedRD) alarmUnits.push('Rettungsdienst (RD)');
    if (protocol.alarmedNA) alarmUnits.push('Notarzt (NA)');
    if (protocol.alarmedPol) alarmUnits.push('Polizei (Pol)');
    if (protocol.alarmedFW) alarmUnits.push('Feuerwehr (FW)');

    const alarmSummary =
      alarmUnits.length > 0 ? alarmUnits.join('  •  ') : 'Keine externen Einsatzmittel alarmiert';

    autoTable(doc, {
      startY: startY,
      theme: 'grid',
      head: [['3. ALARMIERTE EINSATZMITTEL', 'STATUS']],
      body: [
        ['Rettungsdienst (RD)', protocol.alarmedRD ? '[X] ALARMIERT' : '[ ] Nicht angefordert'],
        ['Notarzt (NA)', protocol.alarmedNA ? '[X] ALARMIERT' : '[ ] Nicht angefordert'],
        ['Polizei (Pol)', protocol.alarmedPol ? '[X] ALARMIERT' : '[ ] Nicht angefordert'],
        ['Feuerwehr (FW)', protocol.alarmedFW ? '[X] ALARMIERT' : '[ ] Nicht angefordert'],
        ['Zusammenfassung', alarmSummary],
      ],
      headStyles: {
        fillColor: [71, 85, 105],
        textColor: 255,
        font: fontName,
        fontStyle: 'bold',
        fontSize: 9,
      },
      styles: {
        font: fontName,
        fontSize: 8.5,
        cellPadding: 2.6,
        textColor: darkSlate,
        lineColor: [226, 232, 240],
      },
      columnStyles: {
        0: { fontStyle: 'bold', cellWidth: 62 },
        1: { cellWidth: 'auto' },
      },
      margin: tableMargin,
    });

    startY = (doc as any).lastAutoTable.finalY + 6;

    // Sektion 4: Maßnahmenverlauf beim Ersthelfer (inkl. Abschlusszeitpunkten)
    const history = parseInstructionHistory(protocol.instructionHistory);
    if (history.length > 0) {
      const formatSeconds = (ts?: string | null): string => {
        if (!ts) return '–';
        const d = new Date(ts);
        if (isNaN(d.getTime())) return '–';
        return d.toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' Uhr';
      };

      autoTable(doc, {
        startY: startY,
        theme: 'grid',
        head: [['#', '4. MASSNAHMENVERLAUF ERSTHELFER', 'ÜBERGEBEN', 'ERLEDIGT']],
        body: history.map((e) => [
          String(e.order),
          e.planName ? `${e.name}\n(${e.planName})` : e.name,
          formatSeconds(e.addedAt),
          e.status === 'erledigt' ? formatSeconds(e.completedAt) : 'nicht erledigt',
        ]),
        headStyles: {
          fillColor: [71, 85, 105],
          textColor: 255,
          font: fontName,
          fontStyle: 'bold',
          fontSize: 9,
        },
        styles: {
          font: fontName,
          fontSize: 8.5,
          cellPadding: 2.6,
          textColor: darkSlate,
          lineColor: [226, 232, 240],
        },
        columnStyles: {
          0: { cellWidth: 10, halign: 'right' },
          1: { cellWidth: 'auto', fontStyle: 'bold' },
          2: { cellWidth: 30 },
          3: { cellWidth: 32 },
        },
        margin: tableMargin,
      });

      startY = (doc as any).lastAutoTable.finalY + 6;
    }

    // Sektion 5: Zeitstempel relevanter Ereignisse
    let endTimelineRow: [string, string, string];
    if (!meta?.endedAt && meta?.status === 'Aktiv') {
      endTimelineRow = ['Einsatzstatus', 'Laufend', 'Einsatz zum Exportzeitpunkt noch aktiv'];
    } else if (meta?.endedAt && meta?.isArchived) {
      endTimelineRow = ['Einsatzbeendigung', formatTimestamp(meta.endedAt), 'Einsatz beendet & archiviert'];
    } else if (meta?.endedAt) {
      endTimelineRow = ['Einsatzbeendigung', formatTimestamp(meta.endedAt), 'Einsatz beendet'];
    } else if (meta?.isArchived) {
      endTimelineRow = ['Einsatzstatus', '–', 'Einsatz archiviert'];
    } else {
      endTimelineRow = ['Einsatzbeendigung', '–', 'Kein Endzeitpunkt dokumentiert'];
    }

    const timelineBody = [
      ['Notrufeingang / Einsatzstart', formatTimestamp(meta?.startedAt), 'Eröffnung des Notfalls im System'],
      [
        'Protokollerfassung / Dokumentation',
        `${protocol.date || '–'} ${protocol.time || '–'}`,
        'Primäre Erfassung der Einsatzdetails',
      ],
      endTimelineRow,
      ['PDF-Protokollexport', `${printedAt} Uhr`, 'Offizielles Protokolldokument erzeugt'],
    ];

    autoTable(doc, {
      startY: startY,
      theme: 'grid',
      head: [['EREIGNIS', 'ZEITSTEMPEL', 'HINWEIS / DETAILS']],
      body: timelineBody,
      headStyles: {
        fillColor: primaryColor,
        textColor: 255,
        font: fontName,
        fontStyle: 'bold',
        fontSize: 9,
      },
      styles: {
        font: fontName,
        fontSize: 8.5,
        cellPadding: 2.6,
        textColor: darkSlate,
        lineColor: [226, 232, 240],
      },
      columnStyles: {
        0: { fontStyle: 'bold', cellWidth: 55 },
        1: { cellWidth: 45 },
        2: { cellWidth: 'auto' },
      },
      margin: tableMargin,
    });
  }

  private renderFooters(doc: jsPDF, fontName: string): void {
    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 14;
    const rightX = pageWidth - margin;
    const mutedColor: [number, number, number] = [100, 116, 139];

    const pageCount = (doc as any).internal.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.4);
      doc.line(margin, 285, pageWidth - margin, 285);

      doc.setFont(fontName, 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...mutedColor);
      doc.text(
        'RescueGuide Notrufsystem • Vertrauliches Leitstellen-Einsatzprotokoll • Elektronisch erstellt',
        margin,
        290,
      );
      doc.text(`Seite ${i} von ${pageCount}`, rightX, 290, { align: 'right' });
    }
  }

  private loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'Anonymous';
      img.onload = () => resolve(img);
      img.onerror = (e) => reject(e);
      img.src = src;
    });
  }
}
