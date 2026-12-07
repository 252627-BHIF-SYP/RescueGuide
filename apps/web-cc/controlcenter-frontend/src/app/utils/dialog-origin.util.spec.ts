import { Component } from '@angular/core';
import { MatDialog, MatDialogConfig } from '@angular/material/dialog';
import { EMPTY } from 'rxjs';
import { openDialogFromTrigger, RG_DIALOG_SIZES } from './dialog-origin.util';

@Component({ template: '', standalone: true })
class DummyDialogComponent {}

describe('openDialogFromTrigger', () => {
  function createDialogSpy(): {
    dialog: MatDialog;
    openSpy: jasmine.Spy;
  } {
    const openSpy = jasmine.createSpy('open').and.returnValue({
      id: 'dummy-dialog',
      beforeClosed: () => EMPTY,
    });

    return {
      dialog: { open: openSpy } as unknown as MatDialog,
      openSpy,
    };
  }

  it('provides viewport-safe maxWidth and maxHeight defaults and appends rg-origin-dialog', () => {
    const { dialog, openSpy } = createDialogSpy();

    openDialogFromTrigger(dialog, DummyDialogComponent, { width: '780px' });

    expect(openSpy).toHaveBeenCalledTimes(1);
    const config = openSpy.calls.mostRecent().args[1] as MatDialogConfig;
    expect(config.width).toBe('780px');
    expect(config.maxWidth).toBe('94vw');
    expect(config.maxHeight).toBe('92dvh');
    expect(config.panelClass).toEqual(['rg-origin-dialog']);
  });

  it('preserves explicit maxWidth, maxHeight, and merges panelClass strings/arrays without duplicates', () => {
    const { dialog, openSpy } = createDialogSpy();

    openDialogFromTrigger(dialog, DummyDialogComponent, {
      width: '560px',
      maxWidth: '92vw',
      maxHeight: '90dvh',
      panelClass: 'preview-plan-dialog',
    });

    const firstConfig = openSpy.calls.mostRecent().args[1] as MatDialogConfig;
    expect(firstConfig.maxWidth).toBe('92vw');
    expect(firstConfig.maxHeight).toBe('90dvh');
    expect(firstConfig.panelClass).toEqual(['preview-plan-dialog', 'rg-origin-dialog']);

    openDialogFromTrigger(dialog, DummyDialogComponent, {
      panelClass: ['preview-measure-dialog', 'rg-origin-dialog'],
    });

    const secondConfig = openSpy.calls.mostRecent().args[1] as MatDialogConfig;
    expect(secondConfig.panelClass).toEqual(['preview-measure-dialog', 'rg-origin-dialog']);
  });

  it('exposes consistent RG_DIALOG_SIZES tokens for sm, md, lg, and xl dialogs', () => {
    expect(RG_DIALOG_SIZES.sm.width).toBe('540px');
    expect(RG_DIALOG_SIZES.md.width).toBe('780px');
    expect(RG_DIALOG_SIZES.lg.width).toBe('960px');
    expect(RG_DIALOG_SIZES.xl.width).toBe('1120px');
    expect(RG_DIALOG_SIZES.md.maxWidth).toBe('94vw');
    expect(RG_DIALOG_SIZES.md.maxHeight).toBe('92dvh');
  });
});
