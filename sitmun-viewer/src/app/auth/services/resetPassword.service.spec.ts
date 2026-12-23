import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { SKIP_ERROR_PRESENTATION } from '@config/error-handler.interceptor';

import { ResetPasswordService } from './resetPassword.service';

describe('ResetPasswordService', () => {
  it('leaves the error message of every request to the page', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    const service = TestBed.inject(ResetPasswordService);
    const http = TestBed.inject(HttpTestingController);
    const body = { email: 'user@example.org', codeOTP: '01234567', newPassword: 'x' };

    service.requestNewPassword(body).subscribe();
    service.confirmNewPassword(body).subscribe();
    service.resendNewRequest(body).subscribe();

    const sent = http.match(() => true);
    expect(sent).toHaveLength(3);
    sent.forEach(({ request }) =>
      expect(request.context.get(SKIP_ERROR_PRESENTATION)).toBe(true)
    );
  });
});
