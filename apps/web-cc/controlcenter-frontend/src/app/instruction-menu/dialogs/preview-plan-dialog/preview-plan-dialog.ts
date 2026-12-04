import { Component, Inject, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon'; // Neu importiert für UI-Icons

export interface PreviewPlanDialogData {
  plan: any;
  isSelected?: boolean;
  onDispatch?: () => void;
  actionLabel?: string;
}

@Component({
  selector: 'preview-plan-dialog',
  templateUrl: './preview-plan-dialog.html',
  styleUrl: './preview-plan-dialog.scss',
  standalone: true,
  imports: [
    CommonModule,
    MatDialogModule,
    MatButtonModule,
    MatIconModule
  ]
})
export class PreviewPlanDialog {
  private readonly dialogRef = inject(MatDialogRef<PreviewPlanDialog>, { optional: true });
  readonly failedMeasureImageIds = new Set<number>();

  constructor(@Inject(MAT_DIALOG_DATA) public data: PreviewPlanDialogData) {}

  onImageError(measureId: number): void {
    this.failedMeasureImageIds.add(measureId);
  }

  onDispatchAction(): void {
    if (typeof this.data.onDispatch === 'function') {
      this.data.onDispatch();
      this.dialogRef?.close(true);
    }
  }
}
