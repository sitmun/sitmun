import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule, UntypedFormGroup, Validators } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { Router, UrlSegment, provideRouter } from '@angular/router';

import { TranslateLoader, TranslatePipe, provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';

import { ExternalConfigurationService } from '@app/core/config/external-configuration.service';
import { ExternalService, Resource, ResourceService } from '@app/core/hal';
import { MessagesInterceptorStateService } from '@app/core/interceptors/messages.interceptor';
import { CodeListService, TranslationService } from '@app/domain';
import { LoadingOverlayService } from '@app/services/loading-overlay.service';
import { LoggerService } from '@app/services/logger.service';
import { configureLoggerForTests, provideErrorHandlerForTests } from '@app/testing/test-helpers';

import { BaseFormComponent } from './base-form.component';

class StubResource extends Resource {}

@Component({
  template: '',
  standalone: false,
})
class BaseFormStubComponent extends BaseFormComponent<StubResource> {
  override postFetchData(): void {
    this.entityForm = new UntypedFormGroup({
      name: new FormControl('', Validators.required),
    });
  }
}

describe('BaseFormComponent (duplicate save #384)', () => {
  let component: BaseFormStubComponent;
  let fixture: ComponentFixture<BaseFormStubComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [BaseFormStubComponent],
      imports: [
        ReactiveFormsModule,
        TranslatePipe,
      ],
      providers: [
      provideTranslateService({
          loader: {
            provide: TranslateLoader,
            useFactory: () => ({
              getTranslation: () => of({}),
            }),
          },
        }),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideErrorHandlerForTests(),
        TranslationService,
        CodeListService,
        ResourceService,
        ExternalService,
        LoggerService,
        LoadingOverlayService,
        MessagesInterceptorStateService,
        { provide: MatDialog, useValue: { open: jest.fn(() => ({ afterClosed: () => of(undefined) })) } },
        { provide: 'ExternalConfigurationService', useClass: ExternalConfigurationService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(BaseFormStubComponent);
    component = fixture.componentInstance;
    configureLoggerForTests(TestBed.inject(LoggerService));
    component.postFetchData();
  });

  function setValidPristineForm(): void {
    component.entityForm.patchValue({ name: 'Example' });
    component.entityForm.markAsPristine();
  }

  it('enables save and pending changes for a valid pristine duplicate', () => {
    component.entityID = -1;
    component.duplicateID = 42;
    setValidPristineForm();

    expect(component.canSaveEntity).toBe(true);
    expect((component as any).hasPendingChanges()).toBe(true);
  });

  it('keeps save disabled for an invalid duplicate but still reports pending changes', () => {
    component.entityID = -1;
    component.duplicateID = 42;
    component.entityForm.patchValue({ name: '' });
    component.entityForm.markAsPristine();

    expect(component.canSaveEntity).toBe(false);
    expect((component as any).hasPendingChanges()).toBe(true);
  });

  it('keeps save disabled and no pending changes for a valid pristine edit', () => {
    component.entityID = 7;
    component.duplicateID = -1;
    setValidPristineForm();

    expect(component.canSaveEntity).toBe(false);
    expect((component as any).hasPendingChanges()).toBe(false);
  });

  it('enables save for a valid dirty new form', () => {
    component.entityID = -1;
    component.duplicateID = -1;
    component.entityForm.patchValue({ name: 'Example' });
    component.entityForm.markAsDirty();

    expect(component.canSaveEntity).toBe(true);
  });
});

describe('BaseFormComponent leave guard during a save', () => {
  let component: BaseFormStubComponent;
  let dialog: { open: jest.Mock };
  let finishSave: (outcome: 'ok' | 'error') => void;

  beforeEach(async () => {
    dialog = { open: jest.fn(() => ({ afterClosed: () => of(undefined) })) };
    await TestBed.configureTestingModule({
      declarations: [BaseFormStubComponent],
      imports: [ReactiveFormsModule, TranslatePipe],
      providers: [
        provideTranslateService({
          loader: { provide: TranslateLoader, useFactory: () => ({ getTranslation: () => of({}) }) },
        }),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideErrorHandlerForTests(),
        TranslationService,
        CodeListService,
        ResourceService,
        ExternalService,
        LoggerService,
        LoadingOverlayService,
        MessagesInterceptorStateService,
        { provide: MatDialog, useValue: dialog },
        { provide: 'ExternalConfigurationService', useClass: ExternalConfigurationService },
      ],
    }).compileComponents();

    component = TestBed.createComponent(BaseFormStubComponent).componentInstance;
    configureLoggerForTests(TestBed.inject(LoggerService));
    component.postFetchData();
    component.entityID = 7;
    component.duplicateID = -1;
    component.entityForm.patchValue({ name: 'Example' });
    component.entityForm.markAsPristine();
    // A relation grid row waits to be saved; only afterSave clears the flag.
    (component as any).dataTablesHaveChanges = true;
    jest.spyOn(component, 'saveEntity').mockImplementation(
      () => new Promise<void>((resolve, reject) => {
        finishSave = (outcome) => (outcome === 'ok' ? resolve() : reject(new Error('save failed')));
      }),
    );
  });

  it('lets the user leave without a prompt once the running save succeeds', async () => {
    const saving = component.onSaveButtonClicked();
    const leaving = component.canDeactivate();
    finishSave('ok');

    await expect(leaving).resolves.toBe(true);
    await saving;
    expect(dialog.open).not.toHaveBeenCalled();
  });

  it('still prompts when the running save fails', async () => {
    const saving = component.onSaveButtonClicked();
    const leaving = component.canDeactivate();
    finishSave('error');

    await expect(leaving).resolves.toBe(false);
    await expect(saving).resolves.toBe(false);
    expect(dialog.open).toHaveBeenCalledTimes(1);
  });
});

describe('BaseFormComponent navigation after saving a copy', () => {
  let component: BaseFormStubComponent;
  let navigate: jest.SpyInstance;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [BaseFormStubComponent],
      imports: [ReactiveFormsModule, TranslatePipe],
      providers: [
        provideTranslateService({
          loader: { provide: TranslateLoader, useFactory: () => ({ getTranslation: () => of({}) }) },
        }),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideErrorHandlerForTests(),
        TranslationService,
        CodeListService,
        ResourceService,
        ExternalService,
        LoggerService,
        LoadingOverlayService,
        MessagesInterceptorStateService,
        { provide: MatDialog, useValue: { open: jest.fn(() => ({ afterClosed: () => of(undefined) })) } },
        { provide: 'ExternalConfigurationService', useClass: ExternalConfigurationService },
      ],
    }).compileComponents();

    component = TestBed.createComponent(BaseFormStubComponent).componentInstance;
    configureLoggerForTests(TestBed.inject(LoggerService));
    navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    component.postFetchData();
    component.entityID = -1;
    component.duplicateID = 42;
    component.entityForm.patchValue({ name: 'copy_Example' });
    jest.spyOn(component, 'saveEntity').mockImplementation(async () => {
      component.entityID = 77;
    });
    jest.spyOn(component, 'fetchOriginal').mockResolvedValue(new StubResource());
  });

  function onCopyRoute(...paths: string[]): void {
    (component as any).activatedRoute = { snapshot: { url: paths.map((path) => new UrlSegment(path, {})) } };
  }

  it('opens the edit form of the saved copy', async () => {
    onCopyRoute('territory', '-1', 'territoryForm', '42');

    await component.onSaveButtonClicked();

    expect(navigate).toHaveBeenCalledWith(['/', 'territory', '77', 'territoryForm'], { replaceUrl: true });
  });

  it('keeps the task type segment when the copy is a task', async () => {
    onCopyRoute('taskEdit', '-1', 'edit', '42');

    await component.onSaveButtonClicked();

    expect(navigate).toHaveBeenCalledWith(['/', 'taskEdit', '77', 'edit'], { replaceUrl: true });
  });
});
