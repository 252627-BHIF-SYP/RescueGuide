import { Component, effect, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIcon } from '@angular/material/icon';
import { EmergencyProtocol, EmergencyService } from '../services/emergency.service';
import { PdfExportService, PdfExportMetadata } from '../services/pdf-export.service';
import {
  InstructionHistoryEntry,
  parseInstructionHistory,
} from '../services/instruction-flow.service';

@Component({
  selector: 'app-emergency-checklist',
  standalone: true,
  imports: [CommonModule, FormsModule, MatIcon],
  templateUrl: './emergency-checklist.html',
  styleUrl: './emergency-checklist.scss',
})
export class EmergencyChecklist {
  emergencyData = input.required<EmergencyProtocol>();
  showExportButton = input<boolean>(true);
  meta = input<PdfExportMetadata | null>(null);

  protocolChange = output<EmergencyProtocol>();

  private emergencyService = inject(EmergencyService);
  public pdfExportService = inject(PdfExportService);

  readonly totalFields = 7;
  readonly explicitlyConfirmedOther = signal<boolean>(false);
  private lastProtocolKey: string | null = null;

  constructor() {
    effect(() => {
      const d = this.emergencyData();
      const key = `${d?.id ?? ''}:${d?.emergencyId ?? ''}`;
      if (key !== this.lastProtocolKey) {
        this.lastProtocolKey = key;
        this.explicitlyConfirmedOther.set(false);
      }
    });
  }

  isUnconfirmedOther(): boolean {
    const val = this.emergencyData()?.type?.trim().toLowerCase() ?? '';
    return val === 'sonstiges' && !this.explicitlyConfirmedOther();
  }

  isFilled(field: string): boolean {
    const d = this.emergencyData();
    if (!d) return false;
    switch (field) {
      case 'type': {
        const val = d.type?.trim() ?? '';
        if (!val) return false;
        if (val.toLowerCase() === 'sonstiges') {
          return this.explicitlyConfirmedOther();
        }
        return true;
      }
      case 'address':
        return !!d.address && !!d.address.trim();
      case 'injuredCount':
        return d.injuredCount !== '' && d.injuredCount !== null && d.injuredCount !== undefined;
      case 'description':
        return !!d.description && !!d.description.trim();
      case 'callerName':
        return !!d.callerName && !!d.callerName.trim();
      case 'callbackNumber':
        return !!d.callbackNumber && !!d.callbackNumber.trim();
      case 'callerType':
        return !!d.callerType && !!d.callerType.trim();
      case 'dispatcherName':
        return !!d.dispatcherName && !!d.dispatcherName.trim();
      case 'alarms':
        return !!(d.alarmedRD || d.alarmedNA || d.alarmedPol || d.alarmedFW);
      default:
        return false;
    }
  }

  get filledFieldsCount(): number {
    let count = 0;
    if (this.isFilled('type')) count++;
    if (this.isFilled('address')) count++;
    if (this.isFilled('callerName')) count++;
    if (this.isFilled('callbackNumber')) count++;
    if (this.isFilled('injuredCount')) count++;
    if (this.isFilled('description')) count++;
    if (this.isFilled('alarms')) count++;
    return count;
  }

  get progressPercent(): number {
    return Math.round((this.filledFieldsCount / this.totalFields) * 100);
  }

  get alarmedUnitsCount(): number {
    return this.alarmedUnitCodes.length;
  }

  get alarmedUnitCodes(): string[] {
    const d = this.emergencyData();
    if (!d) return [];
    const units: string[] = [];
    if (d.alarmedRD) units.push('RD');
    if (d.alarmedNA) units.push('NA');
    if (d.alarmedPol) units.push('Pol');
    if (d.alarmedFW) units.push('FW');
    return units;
  }

  onTypeSelection(value: string): void {
    this.emergencyData().type = value;
    this.explicitlyConfirmedOther.set(value.trim().toLowerCase() === 'sonstiges');
    this.onFieldChange();
  }

  onFieldChange() {
    this.emergencyService.updateProtocol(this.emergencyData());
    this.protocolChange.emit(this.emergencyData());
  }

  toggleAlarm(unit: 'RD' | 'NA' | 'Pol' | 'FW') {
    const d = this.emergencyData();
    switch (unit) {
      case 'RD':
        d.alarmedRD = !d.alarmedRD;
        break;
      case 'NA':
        d.alarmedNA = !d.alarmedNA;
        break;
      case 'Pol':
        d.alarmedPol = !d.alarmedPol;
        break;
      case 'FW':
        d.alarmedFW = !d.alarmedFW;
        break;
    }
    this.onFieldChange();
  }

  get instructionHistory(): InstructionHistoryEntry[] {
    return parseInstructionHistory(this.emergencyData()?.instructionHistory);
  }

  get completedHistoryCount(): number {
    return this.instructionHistory.filter((e) => e.status === 'erledigt').length;
  }

  formatHistoryTime(iso?: string | null): string {
    if (!iso) return '–';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '–';
    return `${d.toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} Uhr`;
  }

  exportPdf() {
    const metaData: PdfExportMetadata = {
      emergencyId: this.meta()?.emergencyId ?? this.emergencyService.activeEmergencyId(),
      startedAt: this.meta()?.startedAt,
      endedAt: this.meta()?.endedAt,
      status: this.meta()?.status ?? 'In Bearbeitung',
    };
    this.pdfExportService.exportProtocol(this.emergencyData(), metaData);
  }
}
