import { HttpErrorResponse } from '@angular/common/http';
import { Component, ChangeDetectionStrategy } from '@angular/core';
import { Router } from '@angular/router';

import {
  RequestNewPassword,
  ResetPasswordRequest
} from '@auth/authentication.options';
import { ResetPasswordService } from '@auth/services/resetPassword.service';
import { NavigationPath } from '@config/app.config';
import { TranslateService } from '@ngx-translate/core';

import { NotificationService } from '@app/notifications/services/NotificationService';

import { AuthenticationService } from './../../../auth/services/authentication.service';

@Component({
  standalone: false,
  selector: 'app-forgot-password',
  templateUrl: './forgot-password.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./forgot-password.component.scss']
})
export class ForgotPasswordComponent {
  /* Forgot Password Form */
  recoveryRequest!: RequestNewPassword;
  codeReceived = false;
  showResetPasswordForm = false;

  /* Reset Password Form */
  resetPasswordRequest!: ResetPasswordRequest;

  confirmationNewPassword = '';
  showResendCode = false;

  constructor(
    private resetPasswordService: ResetPasswordService,
    private translateService: TranslateService,
    private notificationService: NotificationService,
    private router: Router,
    private authenticationService: AuthenticationService<unknown>
  ) {
    this.initRequest();
  }

  initRequest() {
    this.recoveryRequest = {
      email: ''
    };

    this.resetPasswordRequest = {
      newPassword: '',
      email: '',
      codeOTP: ''
    };
  }

  /* Forgot Password Form */
  requestNewPassword(): void {
    if (this.recoveryRequest.email && this.checkIfMailIsValid()) {
      const { email } = this.recoveryRequest;
      this.resetPasswordService.requestNewPassword({ email }).subscribe({
        next: () => {
          this.notificationService.success(
            this.translateService.instant(
              'forgotPasswordPage.forgotPasswordForm.mailSent'
            )
          );
          this.codeReceived = true;
          this.resetPasswordRequest.email = email;
          this.recoveryRequest.email = '';
        },
        error: (error: HttpErrorResponse) => this.showMailNotSent(error)
      });
    }
  }

  private showMailNotSent(error: HttpErrorResponse): void {
    this.notificationService.error(
      this.translateService.instant(
        error.status === 429
          ? 'forgotPasswordPage.resetPasswordForm.tooManyRequest'
          : 'forgotPasswordPage.forgotPasswordForm.errorSubmitMail'
      )
    );
  }

  checkIfMailIsValid(): boolean {
    const email: string = this.recoveryRequest.email;
    const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!regex.test(email)) {
      this.translateService
        .get('forgotPasswordPage.forgotPasswordForm.incorrectFormatMail')
        .subscribe((trad) => {
          this.notificationService.error(trad);
        });
      return false;
    }

    return true;
  }

  /* Reset Password Form */
  ConfirmResetPassword(): void {
    // Password is empty
    if (
      this.resetPasswordRequest.newPassword == '' ||
      this.confirmationNewPassword == '' ||
      this.resetPasswordRequest.codeOTP == ''
    ) {
      this.translateService
        .get('forgotPasswordPage.resetPasswordForm.fieldsEmpty')
        .subscribe((trad) => {
          this.notificationService.error(trad);
        });
      return;
    }

    // Passwords does not match
    if (this.resetPasswordRequest.newPassword != this.confirmationNewPassword) {
      this.translateService
        .get('forgotPasswordPage.resetPasswordForm.passwordMismatch')
        .subscribe((trad) => {
          this.notificationService.error(trad);
        });
      return;
    }

    try {
      this.resetPasswordService
        .confirmNewPassword(this.resetPasswordRequest)
        .subscribe({
          next: () => {
            this.translateService
              .get('forgotPasswordPage.resetPasswordForm.success')
              .subscribe((trad) => {
                this.notificationService.success(trad);
              });
            this.initRequest();
            this.authenticationService.logout();
          },
          error: (error: any) => {
            if (error.status === 410) {
              this.translateService
                .get('forgotPasswordPage.resetPasswordForm.gone')
                .subscribe((trad) => {
                  this.notificationService.error(trad);
                });
              if (!this.showResendCode) {
                this.showResendCode = true;
              }
            } else if (error.status === 400) {
              this.translateService
                .get('forgotPasswordPage.resetPasswordForm.badRequest')
                .subscribe((trad) => {
                  const attemptsRemaining = error.error;
                  const message = trad.replace('{0}', attemptsRemaining);
                  this.notificationService.error(message);
                });
            } else if (error.status === 429) {
              this.notificationService.error(
                this.translateService.instant(
                  'forgotPasswordPage.resetPasswordForm.tooManyAttempts'
                )
              );
            } else {
              this.translateService
                .get('forgotPasswordPage.resetPasswordForm.error')
                .subscribe((trad) => {
                  this.notificationService.error(trad);
                });
            }
          }
        });
    } catch {
      this.translateService
        .get('forgotPasswordPage.serverError')
        .subscribe((trad) => {
          this.notificationService.error(trad);
        });
    } finally {
      this.resetPasswordRequest.newPassword = '';
      this.confirmationNewPassword = '';
    }
  }

  previous() {
    if (!this.showResetPasswordForm) {
      void this.router.navigateByUrl(NavigationPath.Auth.Login); // redirect to login page if we are on the forgot password form
    } else {
      this.showResetPasswordForm = false; // redirect to the forgot password form if we are on the reset password form
      this.showResendCode = false;
      this.resetPasswordRequest.codeOTP = '';
      this.resetPasswordRequest.newPassword = '';
      this.confirmationNewPassword = '';
    }
  }

  next() {
    this.showResetPasswordForm = true;
    this.codeReceived = false;
  }

  resendCode() {
    this.resetPasswordService
      .resendNewRequest(this.resetPasswordRequest)
      .subscribe({
        next: () => {
          this.translateService
            .get('forgotPasswordPage.resetPasswordForm.codeResent')
            .subscribe((trad) => {
              this.notificationService.success(trad);
            });
        },
        error: (error: HttpErrorResponse) => this.showMailNotSent(error)
      });
  }
}
