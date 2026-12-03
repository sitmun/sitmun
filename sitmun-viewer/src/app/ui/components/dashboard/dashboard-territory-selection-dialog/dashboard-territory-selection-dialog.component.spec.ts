import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed, fakeAsync, flushMicrotasks } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Router } from '@angular/router';

import { TranslatePipe, provideTranslateService } from '@ngx-translate/core';

import { DashboardTerritorySelectionDialogComponent } from './dashboard-territory-selection-dialog.component';

describe('DashboardTerritorySelectionDialogComponent', () => {
  const territory = { id: 7, name: 'Montseny' };
  let router: { url: string; navigateByUrl: jest.Mock };
  let dialogRef: { close: jest.Mock };

  const create = (url: string) => {
    router = { url, navigateByUrl: jest.fn().mockResolvedValue(true) };
    dialogRef = { close: jest.fn() };
    TestBed.configureTestingModule({
      imports: [TranslatePipe],
      declarations: [DashboardTerritorySelectionDialogComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        provideTranslateService(),
        { provide: Router, useValue: router },
        { provide: MatDialogRef, useValue: dialogRef },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            application: { id: 3, name: 'App' },
            territories: [territory, { id: 8, name: 'Garraf' }]
          }
        }
      ]
    });
    return TestBed.createComponent(DashboardTerritorySelectionDialogComponent)
      .componentInstance;
  };

  it('opens the public territory page and closes the dialog', fakeAsync(() => {
    create('/public/dashboard').onTerritoryInfoClick(territory);
    flushMicrotasks();

    expect(router.navigateByUrl).toHaveBeenCalledWith('/public/territory/7');
    expect(dialogRef.close).toHaveBeenCalled();
  }));

  it('opens the signed-in territory page', fakeAsync(() => {
    create('/user/dashboard').onTerritoryInfoClick(territory);
    flushMicrotasks();

    expect(router.navigateByUrl).toHaveBeenCalledWith('/user/territory/7');
  }));

  it('still opens the map when the territory itself is selected', fakeAsync(() => {
    create('/public/dashboard').onTerritoryClick(territory);
    flushMicrotasks();

    expect(router.navigateByUrl).toHaveBeenCalledWith('/public/map/3/7');
    expect(dialogRef.close).toHaveBeenCalled();
  }));
});
