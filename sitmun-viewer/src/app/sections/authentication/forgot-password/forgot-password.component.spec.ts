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
import { of, throwError } from 'rxjs';

import { NotificationService } from '@app/notifications/services/NotificationService';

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
            confirmNewPassword: jest.fn(),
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

  describe('request of a code', () => {
    let request: jest.Mock;
    let notification: { error: jest.Mock; success: jest.Mock };

    beforeEach(() => {
      request = TestBed.inject(ResetPasswordService)
        .requestNewPassword as unknown as jest.Mock;
      notification = TestBed.inject(
        NotificationService
      ) as unknown as typeof notification;
      component.recoveryRequest.email = 'user@example.org';
    });

    it('announces the mail and offers the code once the server accepts', () => {
      request.mockReturnValue(of('Mail sent'));
      component.requestNewPassword();
      expect(notification.success).toHaveBeenCalledWith(
        'forgotPasswordPage.forgotPasswordForm.mailSent'
      );
      expect(component.codeReceived).toBe(true);
      expect(component.resetPasswordRequest.email).toBe('user@example.org');
    });

    it.each([
      [429, 'forgotPasswordPage.resetPasswordForm.tooManyRequest'],
      [404, 'forgotPasswordPage.forgotPasswordForm.errorSubmitMail']
    ])('says why no mail was sent after a %i', (status, message) => {
      request.mockReturnValue(throwError(() => ({ status })));
      component.requestNewPassword();
      expect(notification.success).not.toHaveBeenCalled();
      expect(notification.error).toHaveBeenCalledWith(message);
      expect(component.codeReceived).toBe(false);
      expect(component.recoveryRequest.email).toBe('user@example.org');
    });
  });

  describe('confirmation of the code', () => {
    let confirm: jest.Mock;
    let error: jest.Mock;

    beforeEach(() => {
      confirm = TestBed.inject(ResetPasswordService)
        .confirmNewPassword as unknown as jest.Mock;
      error = TestBed.inject(NotificationService).error as unknown as jest.Mock;
      component.showResetPasswordForm = true;
      component.resetPasswordRequest = {
        email: 'user@example.org',
        codeOTP: '01234567',
        newPassword: 'New-pass-1'
      };
      component.confirmationNewPassword = 'New-pass-1';
    });

    it.each([
      [429, 'tooManyAttempts', false],
      [410, 'gone', true],
      [400, 'badRequest', false],
      [500, 'error', false]
    ])('a %i shows only the message %s', (status, message, offersCode) => {
      confirm.mockReturnValue(throwError(() => ({ status, error: '2' })));
      component.ConfirmResetPassword();
      expect(error.mock.calls).toEqual([
        [`forgotPasswordPage.resetPasswordForm.${message}`]
      ]);
      expect(component.showResendCode).toBe(offersCode);
      expect(component.showResetPasswordForm).toBe(true);
      expect(component.resetPasswordRequest.email).toBe('user@example.org');
      expect(component.resetPasswordRequest.codeOTP).toBe('01234567');
    });
  });
});
