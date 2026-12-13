import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { RouterModule } from '@angular/router';

import { TranslateLoader, TranslatePipe, provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';

import { EntityFormAlertsComponent } from '@app/components/shared/entity-form-alerts/entity-form-alerts.component';
import { FormToolbarComponent } from '@app/components/shared/form-toolbar/form-toolbar.component';
import { ExternalConfigurationService } from '@app/core/config/external-configuration.service';
import { ExternalService, ResourceService } from '@app/core/hal';
import {
  CodeListService, RoleService, TaskAvailabilityService, TaskService,
  TerritoryService, TranslationService, TaskRelationService, TaskTypeService,
  TaskGroupService, TaskUIService
} from '@app/domain';
import { SitmunFrontendGuiModule } from '@app/frontend-gui/src/lib/public_api';
import { MaterialModule } from '@app/material-module';
import { LoggerService } from '@app/services/logger.service';
import { configureLoggerForTests, provideErrorHandlerForTests } from '@app/testing/test-helpers';

import { TaskLocatorFormComponent } from './task-locator-form.component';

describe('TaskLocatorFormComponent', () => {
  let component: TaskLocatorFormComponent;
  let fixture: ComponentFixture<TaskLocatorFormComponent>;

  beforeAll(async () => {
    await TestBed.configureTestingModule({
      teardown: { destroyAfterEach: 0 as any },
      declarations: [TaskLocatorFormComponent, FormToolbarComponent],
      imports: [
        FormsModule,
        ReactiveFormsModule,
        RouterModule.forRoot([], {}),
        SitmunFrontendGuiModule, EntityFormAlertsComponent,
        MaterialModule,
        MatIconTestingModule,
        TranslatePipe
      ],
      providers: [
      provideTranslateService({
          loader: {
            provide: TranslateLoader,
            useFactory: () => ({
              getTranslation: () => of({})
            })
          }
        }),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideErrorHandlerForTests(),
        TaskService,
        TaskRelationService,
        TaskTypeService,
        TaskGroupService,
        TaskUIService,
        RoleService,
        TerritoryService,
        TaskAvailabilityService,
        CodeListService,
        TranslationService,
        ResourceService,
        ExternalService,
        { provide: 'ExternalConfigurationService', useClass: ExternalConfigurationService }
      ]
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(TaskLocatorFormComponent);
    component = fixture.componentInstance;
    const loggerService = TestBed.inject(LoggerService);
    configureLoggerForTests(loggerService);
    component.entityToEdit = component.empty();
    component.postFetchData();
    fixture.detectChanges();
  });

  afterEach(() => fixture?.destroy());
  afterAll(() => TestBed.resetTestingModule());

  

  describe('Request keys', () => {
    const requestRows = () =>
      component['buildGeocoderParams'](component.entityForm.getRawValue()).filter(p => p.type === 'request');

    it('always declares text', () => {
      expect(component.requestKeys).toEqual(['text']);
      expect(requestRows()).toEqual([{variable: 'text', type: 'request'}]);
    });

    it('declares a filter request parameter while the filter is there', () => {
      component.addMunicipalityCodeFilter();
      component.municipalityCodeFiltersArray.at(0).get('requestParam')!.setValue(' municipi ');

      expect(component.requestKeys).toEqual(['text', 'municipi']);
      expect(requestRows().map(p => p.variable)).toEqual(['text', 'municipi']);

      component.removeMunicipalityCodeFilter(0);

      expect(requestRows().map(p => p.variable)).toEqual(['text']);
    });
  });

  describe('Grid capability classification', () => {
    it('rolesTable should have picker, updater, and status capabilities', () => {
      const table = component['rolesTable'];
      expect(table.hasPickerAdd()).toBe(true);
      expect(table.hasRelationsUpdater()).toBe(true);
      expect(table.hasStatusColumn()).toBe(true);
      expect(table.hasTemplateDialogs()).toBe(false);
    });

    it('availabilitiesTable should have picker, updater, and status capabilities', () => {
      const table = component['availabilitiesTable'];
      expect(table.hasPickerAdd()).toBe(true);
      expect(table.hasRelationsUpdater()).toBe(true);
      expect(table.hasStatusColumn()).toBe(true);
      expect(table.hasTemplateDialogs()).toBe(false);
    });
  });
});
