import { Component, ElementRef, OnDestroy, ViewChild, effect, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIcon } from '@angular/material/icon';
import { EmergencyProtocol, EmergencyService } from '../services/emergency.service';
import { PdfExportService, PdfExportMetadata } from '../services/pdf-export.service';
import {
  InstructionHistoryEntry,
  parseInstructionHistory,
} from '../services/instruction-flow.service';
import { copyTextVerified } from '../utils/clipboard.util';

@Component({
  selector: 'app-emergency-checklist',
  standalone: true,
  imports: [CommonModule, FormsModule, MatIcon],
  templateUrl: './emergency-checklist.html',
  styleUrl: './emergency-checklist.scss',
  host: {
    '[class.is-modal-host]': 'modalLayout()',
  },
})
export class EmergencyChecklist implements OnDestroy {
  @ViewChild('injuredCountInput') injuredCountInput?: ElementRef<HTMLInputElement>;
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

  textVal(value: string | null | undefined): string {
    return typeof value === 'string' ? value.trim() : '';
  }

  private emergencyService = inject(EmergencyService);
  public pdfExportService = inject(PdfExportService);

  readonly totalFields = 7;
  readonly totalDetailsFields = 4;
  readonly explicitlyConfirmedOther = signal<boolean>(false);
  readonly showDetails = signal<boolean>(false);
  readonly stepperOpen = signal<boolean>(false);
  readonly copiedCallback = signal<boolean>(false);
  readonly copyCallbackError = signal<string | null>(null);
  private lastProtocolKey: string | null = null;
  private lastDefaultShowDetails: boolean | null = null;
  private copiedCallbackTimer?: ReturnType<typeof setTimeout>;

  readonly emergencyTypeOptions = [
    { value: 'Medizinischer Notfall', label: 'Medizinisch', icon: 'medical_services' },
    { value: 'Verkehrsunfall', label: 'Verkehrsunfall', icon: 'car_crash' },
    { value: 'Brand', label: 'Brand', icon: 'local_fire_department' },
    { value: 'Polizeilicher Notfall', label: 'Polizei', icon: 'local_police' },
    { value: 'Technische Hilfeleistung', label: 'Technisch', icon: 'build' },
    { value: 'Sonstiges', label: 'Sonstiges', icon: 'more_horiz' },
  ] as const;

  readonly injuredQuickPresets = [0, 1, 2] as const;
  readonly callerTypeOptions = ['Ersthelfer', 'Zeuge', 'Betroffener', 'Angehöriger', 'Passant'] as const;

  constructor() {
    effect(() => {
      const d = this.emergencyData();
      const defaultOpen = this.defaultShowDetails();
      const key = this.getProtocolKey(d);
      if (key !== this.lastProtocolKey || defaultOpen !== this.lastDefaultShowDetails) {
        if (key !== this.lastProtocolKey) {
          this.lastProtocolKey = key;
          this.explicitlyConfirmedOther.set(
            this.modalLayout() || this.emergencyService.isOtherTypeConfirmed(key),
          );
          this.stepperOpen.set(this.isInjuredCountThreeOrMore());
        }
        this.lastDefaultShowDetails = defaultOpen;
        this.showDetails.set(defaultOpen);
      }
    });
  }

  ngOnDestroy(): void {
    if (this.copiedCallbackTimer) {
      clearTimeout(this.copiedCallbackTimer);
      this.copiedCallbackTimer = undefined;
    }
  }

  private getProtocolKey(d: EmergencyProtocol | null | undefined): string {
    return `${d?.id ?? ''}:${d?.emergencyId ?? ''}`;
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
    if (this.modalLayout()) return false;
    const val = this.emergencyData()?.type?.trim().toLowerCase() ?? '';
    return val === 'sonstiges' && !this.explicitlyConfirmedOther();
  }

  get normalizedInjuredCount(): number | null {
    const raw = this.emergencyData()?.injuredCount;
    if (raw === '' || raw === null || raw === undefined) return null;
    const num = typeof raw === 'number' ? raw : Number(String(raw).trim());
    if (!Number.isFinite(num) || num < 0) return null;
    return Math.trunc(num);
  }

  isFilled(field: string): boolean {
    const d = this.emergencyData();
    if (!d) return false;
    switch (field) {
      case 'type': {
        const val = d.type?.trim() ?? '';
        if (!val) return false;
        if (val.toLowerCase() === 'sonstiges') {
          return this.modalLayout() || this.explicitlyConfirmedOther();
        }
        return true;
      }
      case 'address':
        return !!d.address && !!d.address.trim();
      case 'injuredCount':
        return this.normalizedInjuredCount !== null;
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

  patchField(patch: Partial<EmergencyProtocol>): void {
    const updated: EmergencyProtocol = {
      ...this.emergencyData(),
      ...patch,
    };
    if (this.syncActiveSession()) {
      this.emergencyService.updateProtocol(patch);
    }
    this.protocolChange.emit(updated);
  }

  onTypeSelection(value: string): void {
    const isOther = value.trim().toLowerCase() === 'sonstiges';
    this.explicitlyConfirmedOther.set(isOther);
    if (isOther) {
      this.emergencyService.markOtherTypeConfirmed(this.getProtocolKey(this.emergencyData()));
    }
    this.patchField({ type: value });
  }

  isTypeSelected(value: string): boolean {
    const current = this.emergencyData()?.type?.trim() ?? '';
    if (!current) return false;
    if (value === 'Sonstiges') {
      return current.toLowerCase() === 'sonstiges' && (this.modalLayout() || this.explicitlyConfirmedOther());
    }
    return current === value;
  }

  selectType(value: string): void {
    this.onTypeSelection(value);
  }

  isInjuredCountThreeOrMore(): boolean {
    const count = this.normalizedInjuredCount;
    return count !== null && count >= 3;
  }

  isInjuredMoreActive(): boolean {
    return this.isInjuredCountThreeOrMore();
  }

  isInjuredPresetActive(preset: number): boolean {
    return this.normalizedInjuredCount === preset;
  }

  setInjuredCount(count: number): void {
    const normalized = Math.max(0, Math.trunc(count));
    this.stepperOpen.set(normalized >= 3);
    this.patchField({ injuredCount: normalized });
  }

  selectInjuredMore(): void {
    this.stepperOpen.set(true);
    const current = this.normalizedInjuredCount;
    if (current === null || current < 3) {
      this.patchField({ injuredCount: 3 });
    }
    setTimeout(() => {
      this.injuredCountInput?.nativeElement?.focus();
      this.injuredCountInput?.nativeElement?.select();
    }, 0);
  }

  stepInjuredCount(delta: number): void {
    const current = this.normalizedInjuredCount ?? 0;
    const next = Math.max(0, current + delta);
    this.stepperOpen.set(next >= 3);
    this.patchField({ injuredCount: next });
  }

  onInjuredKeydown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.stepInjuredCount(1);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.stepInjuredCount(-1);
      return;
    }
    const allowedControlKeys = [
      'Backspace',
      'Delete',
      'Tab',
      'Escape',
      'Enter',
      'ArrowLeft',
      'ArrowRight',
      'Home',
      'End',
    ];
    if (allowedControlKeys.includes(event.key)) return;
    if (!/^\d$/.test(event.key)) {
      event.preventDefault();
    }
  }

  onInjuredInputChange(raw: string | number | null): void {
    let sanitized: '' | number = '';
    if (raw !== '' && raw !== null && raw !== undefined) {
      const str = String(raw).trim();
      if (str !== '') {
        if (/^-?\d+(\.\d+)?$/.test(str)) {
          sanitized = Math.max(0, Math.trunc(Number(str)));
        } else {
          const digitsOnly = str.replace(/\D+/g, '');
          sanitized = digitsOnly === '' ? '' : Math.max(0, Math.trunc(Number(digitsOnly)));
        }
      }
    }

    if (this.injuredCountInput?.nativeElement) {
      this.injuredCountInput.nativeElement.value = sanitized === '' ? '' : String(sanitized);
    }

    this.patchField({ injuredCount: sanitized });
  }

  onInjuredInputBlur(): void {
    if (!this.isInjuredCountThreeOrMore()) {
      this.stepperOpen.set(false);
    }
  }

  onFieldChange() {
    const snapshot: EmergencyProtocol = { ...this.emergencyData() };
    if (this.syncActiveSession()) {
      this.emergencyService.updateProtocol(snapshot);
    }
    this.protocolChange.emit(snapshot);
  }

  toggleAlarm(unit: 'RD' | 'NA' | 'Pol' | 'FW') {
    const d = this.emergencyData();
    switch (unit) {
      case 'RD':
        this.patchField({ alarmedRD: !d.alarmedRD });
        break;
      case 'NA':
        this.patchField({ alarmedNA: !d.alarmedNA });
        break;
      case 'Pol':
        this.patchField({ alarmedPol: !d.alarmedPol });
        break;
      case 'FW':
        this.patchField({ alarmedFW: !d.alarmedFW });
        break;
    }
  }

  selectCallerType(value: string): void {
    this.patchField({ callerType: value });
  }

  isCallerTypeSelected(value: string): boolean {
    return (this.emergencyData()?.callerType?.trim().toLowerCase() ?? '') === value.toLowerCase();
  }

  get callbackTelHref(): string | null {
    const raw = this.emergencyData()?.callbackNumber?.trim() ?? '';
    if (!raw) return null;
    const sanitized = raw.replace(/(?!^\+)[^\d]/g, '');
    return /\d/.test(sanitized) ? `tel:${sanitized}` : null;
  }

  copyCallbackNumber(): void {
    const value = this.emergencyData()?.callbackNumber?.trim() ?? '';
    if (!value) return;
    this.copyCallbackError.set(null);

    copyTextVerified(value, {
      onSuccess: () => {
        this.copyCallbackError.set(null);
        this.copiedCallback.set(true);
        if (this.copiedCallbackTimer) {
          clearTimeout(this.copiedCallbackTimer);
        }
        this.copiedCallbackTimer = setTimeout(() => {
          this.copiedCallback.set(false);
          this.copiedCallbackTimer = undefined;
        }, 2500);
      },
      onError: () => {
        this.copiedCallback.set(false);
        this.copyCallbackError.set('Rückrufnummer konnte nicht kopiert werden.');
      },
    });
  }

  dismissCopyCallbackError(): void {
    this.copyCallbackError.set(null);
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
