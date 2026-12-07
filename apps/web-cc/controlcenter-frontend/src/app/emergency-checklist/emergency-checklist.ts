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
  defaultShowDetails = input<boolean>(false);
  modalLayout = input<boolean>(false);
  syncActiveSession = input<boolean>(false);
  readOnly = input<boolean>(false);

  protocolChange = output<EmergencyProtocol>();

  get activeAlarms(): Array<{ code: string; label: string; cssClass: string }> {
    const data = this.emergencyData();
    const alarms: Array<{ code: string; label: string; cssClass: string }> = [];
    if (data.alarmedRD) alarms.push({ code: 'RD', label: 'Rettungsdienst', cssClass: 'rd' });
    if (data.alarmedNA) alarms.push({ code: 'NA', label: 'Notarzt', cssClass: 'na' });
    if (data.alarmedPol) alarms.push({ code: 'Pol', label: 'Polizei', cssClass: 'pol' });
    if (data.alarmedFW) alarms.push({ code: 'FW', label: 'Feuerwehr', cssClass: 'fw' });
    return alarms;
  }

  get alarmSummaryText(): string {
    return this.activeAlarms.length > 0
      ? this.activeAlarms.map((a) => a.code).join(', ')
      : 'Keine';
  }

  private emergencyService = inject(EmergencyService);
  public pdfExportService = inject(PdfExportService);

  readonly totalFields = 7;
  readonly totalDetailsFields = 4;
  readonly explicitlyConfirmedOther = signal<boolean>(false);
  readonly showDetails = signal<boolean>(false);
  readonly showInjuredStepper = signal<boolean>(false);
  private lastProtocolKey: string | null = null;
  private lastDefaultShowDetails: boolean | null = null;

  readonly emergencyTypeOptions = [
    { value: 'Medizinischer Notfall', label: 'Medizinisch', icon: 'medical_services' },
    { value: 'Verkehrsunfall', label: 'Verkehrsunfall', icon: 'car_crash' },
    { value: 'Brand', label: 'Brand', icon: 'local_fire_department' },
    { value: 'Polizeilicher Notfall', label: 'Polizei', icon: 'local_police' },
    { value: 'Technische Hilfeleistung', label: 'Technisch', icon: 'build' },
    { value: 'Sonstiges', label: 'Sonstiges', icon: 'more_horiz' },
  ] as const;

  readonly injuredQuickPresets = [0, 1, 2] as const;

  constructor() {
    effect(() => {
      const d = this.emergencyData();
      const defaultOpen = this.defaultShowDetails();
      const key = `${d?.id ?? ''}:${d?.emergencyId ?? ''}`;
      if (key !== this.lastProtocolKey || defaultOpen !== this.lastDefaultShowDetails) {
        if (key !== this.lastProtocolKey) {
          this.lastProtocolKey = key;
          this.explicitlyConfirmedOther.set(false);
          this.showInjuredStepper.set(this.isInjuredCountThreeOrMore());
        }
        this.lastDefaultShowDetails = defaultOpen;
        this.showDetails.set(defaultOpen);
      }
    });
  }

  toggleDetails(): void {
    this.showDetails.update((v) => !v);
  }

  get detailsFilledCount(): number {
    let count = 0;
    if (this.isFilled('callerName')) count++;
    if (this.isFilled('callbackNumber')) count++;
    if (this.isFilled('callerType')) count++;
    if (this.isFilled('dispatcherName')) count++;
    return count;
  }

  get detailsPreview(): string {
    const d = this.emergencyData();
    if (!d) return '';
    return [d.callerName?.trim(), d.callbackNumber?.trim()].filter(Boolean).join(' · ');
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

  isInjuredCountThreeOrMore(): boolean {
    return this.isFilled('injuredCount') && Number(this.emergencyData().injuredCount) >= 3;
  }

  isInjuredMoreActive(): boolean {
    return this.showInjuredStepper() || this.isInjuredCountThreeOrMore();
  }

  isInjuredPresetActive(preset: number): boolean {
    return (
      !this.isInjuredMoreActive() &&
      this.isFilled('injuredCount') &&
      Number(this.emergencyData().injuredCount) === preset
    );
  }

  setInjuredCount(count: number): void {
    const normalized = Math.max(0, count);
    this.emergencyData().injuredCount = normalized;
    this.showInjuredStepper.set(normalized >= 3);
    this.onFieldChange();
  }

  selectInjuredMore(): void {
    this.showInjuredStepper.set(true);
    const raw = this.emergencyData().injuredCount;
    const hasNumber = raw !== '' && raw !== null && raw !== undefined && !Number.isNaN(Number(raw));
    if (!hasNumber || Number(raw) < 3) {
      this.emergencyData().injuredCount = 3;
      this.onFieldChange();
    }
  }

  stepInjuredCount(delta: number): void {
    const raw = this.emergencyData().injuredCount;
    const hasNumber = raw !== '' && raw !== null && raw !== undefined && !Number.isNaN(Number(raw));
    const current = hasNumber ? Number(raw) : 0;
    const next = hasNumber ? Math.max(0, current + delta) : delta > 0 ? 1 : 0;
    this.emergencyData().injuredCount = next;
    this.showInjuredStepper.set(true);
    this.onFieldChange();
  }

  onFieldChange() {
    if (this.syncActiveSession()) {
      this.emergencyService.updateProtocol(this.emergencyData());
    }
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
