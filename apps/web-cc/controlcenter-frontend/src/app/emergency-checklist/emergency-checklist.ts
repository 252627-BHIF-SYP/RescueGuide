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

  readonly emergencyTypeOptions = [
    { value: 'Medizinischer Notfall', label: 'Medizinisch', icon: 'medical_services' },
    { value: 'Verkehrsunfall', label: 'Verkehrsunfall', icon: 'car_crash' },
    { value: 'Brand', label: 'Brand', icon: 'local_fire_department' },
    { value: 'Polizeilicher Notfall', label: 'Polizei', icon: 'local_police' },
    { value: 'Technische Hilfeleistung', label: 'Technisch', icon: 'build' },
    { value: 'Sonstiges', label: 'Sonstiges', icon: 'more_horiz' },
  ] as const;

  readonly injuredPresets = [0, 1, 2, 3, 4] as const;
  readonly quickNoteTags = ['Ansprechbar', 'Bewusstlos', 'Atemnot', 'Starke Blutung'] as const;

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

  isTypeSelected(value: string): boolean {
    const current = this.emergencyData()?.type?.trim() ?? '';
    if (!current) return false;
    if (value === 'Sonstiges') {
      return current.toLowerCase() === 'sonstiges' && this.explicitlyConfirmedOther();
    }
    return current === value;
  }

  selectType(value: string): void {
    this.onTypeSelection(value);
  }

  isInjuredPresetActive(preset: number): boolean {
    return this.isFilled('injuredCount') && Number(this.emergencyData().injuredCount) === preset;
  }

  setInjuredCount(count: number): void {
    this.emergencyData().injuredCount = Math.max(0, count);
    this.onFieldChange();
  }

  stepInjuredCount(delta: number): void {
    const raw = this.emergencyData().injuredCount;
    const hasNumber = raw !== '' && raw !== null && raw !== undefined && !Number.isNaN(Number(raw));
    const current = hasNumber ? Number(raw) : 0;
    const next = hasNumber ? Math.max(0, current + delta) : delta > 0 ? 1 : 0;
    this.emergencyData().injuredCount = next;
    this.onFieldChange();
  }

  hasQuickNote(tag: string): boolean {
    const desc = this.emergencyData()?.description ?? '';
    return desc
      .split(',')
      .map((part) => part.trim().toLowerCase())
      .includes(tag.toLowerCase());
  }

  toggleQuickNote(tag: string): void {
    const desc = this.emergencyData()?.description ?? '';
    const parts = desc
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    const idx = parts.findIndex((part) => part.toLowerCase() === tag.toLowerCase());
    if (idx >= 0) {
      parts.splice(idx, 1);
    } else {
      parts.push(tag);
    }
    this.emergencyData().description = parts.join(', ');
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
