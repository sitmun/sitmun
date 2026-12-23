import { ComponentFixture, TestBed } from '@angular/core/testing';

import { provideTranslateService, TranslateService } from '@ngx-translate/core';

import { NotificationService } from '@app/notifications/services/NotificationService';

import { NotificationComponent } from './notification.component';

describe('NotificationComponent', () => {
  let component: NotificationComponent;
  let fixture: ComponentFixture<NotificationComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [NotificationComponent],
      providers: [provideTranslateService()]
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('es', {
      'notification.title.success': 'Hecho',
      'notification.title.warning': 'Aviso',
      'notification.title.error': 'Error'
    });
    translate.use('es');
    fixture = TestBed.createComponent(NotificationComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it.each([
    ['success', 'Hecho'],
    ['warning', 'Aviso'],
    ['error', 'Error']
  ] as const)(
    'titles a %s notification in the viewer language',
    (kind, title) => {
      TestBed.inject(NotificationService)[kind]('Mensaje');

      const box = (fixture.nativeElement as HTMLElement).querySelector(
        `.message-box.${kind}`
      );
      expect(box?.querySelector('b')?.textContent).toBe(title);
      expect(box?.textContent).toContain('Mensaje');
    }
  );
});
