import {
  Component,
  Inject,
  ChangeDetectorRef,
  ViewChild,
  ElementRef,
  HostListener,
  OnInit,
  OnDestroy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, FormGroup, AbstractControl, ValidationErrors, FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatIconModule } from '@angular/material/icon';
import { MatAutocompleteModule, MatAutocompleteSelectedEvent } from '@angular/material/autocomplete';
import { InstructionMenuService } from '../../../services/instruction-menu.service';
import { Subscription } from 'rxjs';

@Component({
  selector: 'create-measure-dialog',
  templateUrl: './create-measure-dialog.html',
  styleUrl: './create-measure-dialog.scss',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatDialogModule,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatIconModule,
    MatAutocompleteModule
  ]
})
export class CreateMeasureDialog implements OnInit, OnDestroy {
  @ViewChild('fileInput') fileInput!: ElementRef<HTMLInputElement>;
  @ViewChild('discardKeepBtn') discardKeepBtn?: ElementRef<HTMLButtonElement>;
  measureForm: FormGroup;
  imagePreview?: string;
  isDraggingOver = false;
  fileError?: string;
  showDiscardConfirm = false;
  isSaving = false;
  saveError: string | null = null;

  tags: string[] = [];
  customTagInput: string = '';
  tagError?: string;

  private initialSnapshot = '';
  private dialogSubs = new Subscription();

  get allKnownTags(): string[] {
    return this.service.getAllKnownTags();
  }

  get filteredTagSuggestions(): string[] {
    const term = (this.customTagInput || '').trim().toLowerCase();
    if (!term) return [];
    return this.allKnownTags
      .filter(t => t.toLowerCase().includes(term) && !this.tags.includes(t))
      .slice(0, 8);
  }

  constructor(
    private fb: FormBuilder,
    private dialogRef: MatDialogRef<CreateMeasureDialog>,
    private cdr: ChangeDetectorRef,
    public service: InstructionMenuService,
    @Inject(MAT_DIALOG_DATA) public data: any
  ) {
    const trimmedRequired = (ctrl: AbstractControl): ValidationErrors | null =>
      (ctrl.value || '').trim().length > 0 ? null : { required: true };

    this.measureForm = this.fb.group({
      name: [data?.measure?.name || '', trimmedRequired],
      description: [data?.measure?.description || ''],
      imageUrl: [data?.measure?.imageUrl || '']
    });
    this.imagePreview = data?.measure?.imageUrl;
    this.tags = Array.isArray(data?.measure?.tags) ? [...data.measure.tags] : [];
    this.initialSnapshot = this.buildSnapshot();
    this.dialogRef.disableClose = true;
  }

  ngOnInit(): void {
    this.dialogSubs.add(
      this.dialogRef.backdropClick().subscribe(() => this.requestClose()),
    );
    this.dialogSubs.add(
      this.dialogRef.keydownEvents().subscribe((event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          if (this.showDiscardConfirm) {
            this.cancelDiscard();
          } else {
            this.requestClose();
          }
        }
      }),
    );
  }

  ngOnDestroy(): void {
    this.dialogSubs.unsubscribe();
  }

  private buildSnapshot(): string {
    return JSON.stringify({
      name: (this.measureForm.get('name')?.value || '').trim(),
      description: (this.measureForm.get('description')?.value || '').trim(),
      imageUrl: this.measureForm.get('imageUrl')?.value || '',
      tags: this.tags,
    });
  }

  hasUnsavedChanges(): boolean {
    return this.buildSnapshot() !== this.initialSnapshot;
  }

  hasContent(): boolean {
    const desc = (this.measureForm.get('description')?.value || '').trim();
    return Boolean(desc || this.imagePreview);
  }

  isMeasureValid(): boolean {
    return Boolean(this.measureForm.valid && this.hasContent());
  }

  requestClose(): void {
    if (this.isSaving) return;
    if (this.hasUnsavedChanges()) {
      this.showDiscardConfirm = true;
      this.cdr.markForCheck();
      setTimeout(() => this.discardKeepBtn?.nativeElement?.focus(), 0);
      return;
    }
    this.dialogRef.close();
  }

  dismissSaveError(): void {
    this.saveError = null;
    this.cdr.markForCheck();
  }

  cancelDiscard(): void {
    this.showDiscardConfirm = false;
    this.cdr.markForCheck();
  }

  confirmDiscard(): void {
    this.dialogRef.close();
  }

  triggerFileSelect() {
    this.fileInput.nativeElement.click();
  }

  onImageSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) {
      return;
    }
    this.processFile(input.files[0]);
  }

  onDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.isDraggingOver = true;
  }

  onDragLeave(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.isDraggingOver = false;
  }

  onFileDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.isDraggingOver = false;
    if (event.dataTransfer?.files && event.dataTransfer.files.length > 0) {
      this.processFile(event.dataTransfer.files[0]);
    }
  }

  @HostListener('window:paste', ['$event'])
  onPaste(event: ClipboardEvent) {
    const items = event.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) {
          this.processFile(file);
          break;
        }
      }
    }
  }

  processFile(file: File) {
    this.fileError = undefined;

    if (!file.type.startsWith('image/')) {
      this.fileError = 'Nur Bildformate (PNG, JPG, SVG, WebP) sind zulässig.';
      this.cdr.markForCheck();
      return;
    }

    // Limit to 5MB
    if (file.size > 5 * 1024 * 1024) {
      this.fileError = 'Das Bild überschreitet die Maximalgröße von 5 MB.';
      this.cdr.markForCheck();
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      this.imagePreview = result;
      this.measureForm.get('imageUrl')?.setValue(result);
      this.cdr.markForCheck();
    };
    reader.readAsDataURL(file);
  }

  removeImage(): void {
    this.imagePreview = undefined;
    this.fileError = undefined;
    this.measureForm.get('imageUrl')?.setValue('');
    if (this.fileInput?.nativeElement) {
      this.fileInput.nativeElement.value = '';
    }
    this.cdr.markForCheck();
  }

  // ── Tag Operations ──────────────────────────────────────────────────
  addTag(rawTag: string): void {
    const tag = this.service.toTitleCase((rawTag || '').trim().replace(/^[#,]/, ''));
    if (!tag) return;

    if (tag.length > 50) {
      this.tagError = 'Ein Tag darf maximal 50 Zeichen lang sein.';
      this.cdr.markForCheck();
      return;
    }
    if (!/^\p{L}+$/u.test(tag)) {
      this.tagError = 'Tags dürfen nur aus Buchstaben bestehen (keine Zahlen, Leerzeichen oder Sonderzeichen).';
      this.cdr.markForCheck();
      return;
    }
    this.tagError = undefined;

    if (!this.tags.includes(tag)) {
      this.tags.push(tag);
    }
    this.customTagInput = '';
    this.cdr.markForCheck();
  }

  onTagSelected(event: MatAutocompleteSelectedEvent): void {
    this.addTag(event.option.viewValue);
  }

  onTagInput(): void {
    if (this.tagError) {
      this.tagError = undefined;
      this.cdr.markForCheck();
    }
  }

  removeTag(tag: string): void {
    this.tags = this.tags.filter(t => t !== tag);
    this.cdr.markForCheck();
  }

  onTagKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      this.addTag(this.customTagInput);
    }
  }

  submit() {
    if (!this.isMeasureValid() || this.isSaving) return;

    const name = (this.measureForm.get('name')?.value || '').trim();
    const description = this.measureForm.get('description')?.value || '';
    const imageUrl = this.measureForm.get('imageUrl')?.value || '';

    this.isSaving = true;
    this.saveError = null;
    this.cdr.markForCheck();

    if (this.data?.measure) {
      this.service.editMeasure(this.data.measure, name, description, imageUrl, this.tags).subscribe({
        next: () => {
          this.isSaving = false;
          this.dialogRef.close({
            saved: true,
            measure: {
              ...this.data.measure,
              name,
              description,
              imageUrl,
              tags: [...this.tags],
            },
          });
        },
        error: (err) => {
          console.error('Failed to edit measure', err);
          this.isSaving = false;
          this.saveError =
            'Änderungen konnten nicht gespeichert werden. Ihre Eingaben bleiben erhalten – bitte erneut versuchen.';
          this.cdr.markForCheck();
        },
      });
      return;
    }

    this.service.createMeasure(name, description, imageUrl, this.tags).subscribe({
      next: (newMeasure) => {
        this.isSaving = false;
        this.dialogRef.close({ saved: true, measure: newMeasure });
      },
      error: (err) => {
        console.error('Failed to create measure', err);
        this.isSaving = false;
        this.saveError =
          'Maßnahme konnte nicht erstellt werden. Ihre Eingaben bleiben erhalten – bitte erneut versuchen.';
        this.cdr.markForCheck();
      },
    });
  }
}
