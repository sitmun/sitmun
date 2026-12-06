import { NgOptimizedImage } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';

import { AuthenticationService } from '@auth/services/authentication.service';
import { ResetPasswordService } from '@auth/services/resetPassword.service';
import { TranslatePipe, provideTranslateService } from '@ngx-translate/core';
import { FormFieldInputComponent } from '@ui/components/form-field-input/form-field-input.component';
import { PrimaryButtonComponent } from '@ui/components/primary-button/primary-button.component';

import { NotificationService } from '../../../notifications/services/NotificationService';
import { ForgotPasswordComponent } from './forgot-password.component';

describe('ForgotPasswordComponent', () => {
  let component: ForgotPasswordComponent;
  let fixture: ComponentFixture<ForgotPasswordComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        TranslatePipe,
        NgOptimizedImage,
        MatIconModule
      ],
      declarations: [
        ForgotPasswordComponent,
        PrimaryButtonComponent,
        FormFieldInputComponent
      ],
      providers: [
      provideTranslateService(),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: Router,
          useValue: {
            navigate: jest.fn(),
            navigateByUrl: jest.fn()
          }
        },
        {
          provide: ResetPasswordService,
          useValue: {
            requestNewPassword: jest.fn(),
            resetPassword: jest.fn(),
            validateToken: jest.fn()
          }
        },
        {
          provide: AuthenticationService,
          useValue: {
            login: jest.fn(),
            isLoggedIn: jest.fn(),
            getAuthConfig: jest.fn()
          }
        },
        {
          provide: NotificationService,
          useValue: {
            error: jest.fn(),
            success: jest.fn(),
            info: jest.fn(),
            warning: jest.fn()
          }
        }
      ]
    });
    fixture = TestBed.createComponent(ForgotPasswordComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('keeps a 60 character email', () => {
    const email = `${'a'.repeat(48)}@example.com`;
    const input = fixture.nativeElement.querySelector(
      'input[name="mail"]'
    ) as HTMLInputElement;
    input.value = email;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(component.recoveryRequest.email).toBe(email);
    expect(component.recoveryRequest.email.length).toBe(60);
  });
});
