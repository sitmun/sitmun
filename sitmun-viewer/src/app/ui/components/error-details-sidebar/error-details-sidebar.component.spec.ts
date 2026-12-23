import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { TranslatePipe, TranslateService, provideTranslateService } from '@ngx-translate/core';
import { BehaviorSubject } from 'rxjs';

import { ErrorEntry, ErrorTrackingService } from '@app/services/error-tracking.service';
import { SidebarManagerService } from '@app/services/sidebar-manager.service';

import es from '../../../../assets/i18n/es.json';
import { ErrorDetailsSidebarComponent } from './error-details-sidebar.component';

describe('ErrorDetailsSidebarComponent', () => {
  let fixture: ComponentFixture<ErrorDetailsSidebarComponent>;
  let activeSidebar$: BehaviorSubject<string | null>;
  let errors: ErrorEntry[];

  beforeEach(async () => {
    errors = [];
    activeSidebar$ = new BehaviorSubject<string | null>(null);

    await TestBed.configureTestingModule({
      imports: [TranslatePipe],
      declarations: [ErrorDetailsSidebarComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
      provideTranslateService(),
        {
          provide: SidebarManagerService,
          useValue: {
            activeSidebar$,
            getActiveSidebar: () => activeSidebar$.value,
            openSidebar: (id: string) => activeSidebar$.next(id),
            closeSidebar: () => activeSidebar$.next(null)
          }
        },
        {
          provide: ErrorTrackingService,
          useValue: {
            errors$: new BehaviorSubject([]),
            getErrors: () => errors
          }
        }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(ErrorDetailsSidebarComponent);
    fixture.detectChanges();
  });

  it('does not render sidebar DOM when closed', () => {
    expect(fixture.nativeElement.querySelector('.error-sidebar')).toBeNull();
  });

  it('renders sidebar when open', () => {
    activeSidebar$.next('error');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.error-sidebar')).not.toBeNull();
  });

  it('labels the fields of an error in the viewer language', () => {
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('es', es);
    translate.use('es');
    errors = [
      {
        type: 'http',
        message: '',
        httpStatus: 500,
        url: '/api',
        stackTrace: 'at x',
        details: { a: 1 },
        timestamp: new Date()
      } as unknown as ErrorEntry
    ];
    activeSidebar$.next('error');
    fixture.detectChanges();

    const labels = [...fixture.nativeElement.querySelectorAll('.error-detail-row strong')].map(
      (el: Element) => el.textContent?.trim()
    );
    expect(labels).toEqual([
      'Traza de la pila:',
      'Detalles del Error:',
      'Estado HTTP:',
      'URL:',
      'Fecha y hora:',
      'Detalles:'
    ]);
    expect(fixture.nativeElement.querySelector('.no-message').textContent.trim()).toBe(
      'El error no tiene mensaje'
    );
  });
});
