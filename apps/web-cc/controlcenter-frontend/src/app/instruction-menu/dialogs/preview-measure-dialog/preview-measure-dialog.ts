import { Component, Inject, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { Measure } from '../../../services/instruction-menu.service';

export interface PreviewMeasureDialogData {
  measure: Measure;
  isSelected?: boolean;
  toggleSelection?: () => void;
  actionLabel?: string;
  closeOnAction?: boolean;
}

@Component({
  selector: 'preview-measure-dialog',
  templateUrl: './preview-measure-dialog.html',
  styleUrl: './preview-measure-dialog.scss',
  standalone: true,
  imports: [
    CommonModule,
    MatDialogModule,
    MatButtonModule,
    MatIconModule
  ]
})
export class PreviewMeasureDialog {
  private readonly dialogRef = inject(MatDialogRef<PreviewMeasureDialog>, { optional: true });
  imageFailed = false;

  constructor(@Inject(MAT_DIALOG_DATA) public data: PreviewMeasureDialogData) {}

  onImageError(): void {
    this.imageFailed = true;
  }

  onToggle(): void {
    if (typeof this.data.toggleSelection === 'function') {
      this.data.toggleSelection();
      if (this.data.closeOnAction) {
        this.dialogRef?.close(true);
      } else {
        this.data.isSelected = !this.data.isSelected;
      }
    }
  }
}
