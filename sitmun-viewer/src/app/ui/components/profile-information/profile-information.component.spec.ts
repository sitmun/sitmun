import { NgOptimizedImage } from '@angular/common';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { provideTranslateService, TranslateService } from '@ngx-translate/core';

import { NotificationService } from '@app/notifications/services/NotificationService';

import { ProfileInformationComponent } from './profile-information.component';

describe('ProfileInformationComponent', () => {
  let component: ProfileInformationComponent;
  let fixture: ComponentFixture<ProfileInformationComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [NgOptimizedImage],
      declarations: [ProfileInformationComponent],
      providers: [provideTranslateService()]
    });
    fixture = TestBed.createComponent(ProfileInformationComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('asks for a value in the viewer language', () => {
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('es', { 'profile.valueRequired': 'Escriba un valor' });
    translate.use('es');
    const warning = jest.spyOn(TestBed.inject(NotificationService), 'warning');

    component.newProfileValue = '';
    component.editInformation();

    expect(warning).toHaveBeenCalledWith('Escriba un valor');
  });
});
