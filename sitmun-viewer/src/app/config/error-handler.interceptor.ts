import {
  HttpContextToken,
  HttpEvent,
  HttpHandler,
  HttpHeaders,
  HttpInterceptor,
  HttpRequest
} from '@angular/common/http';
import { Injectable, Injector } from '@angular/core';

import { TranslateService } from '@ngx-translate/core';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { NotificationService } from '../notifications/services/NotificationService';
import { ErrorTrackingService } from '../services/error-tracking.service';
import { translateBackendError } from '../utils/problem-detail.utils';
import { isSitmunBackendApiUrl } from './backend-api-url';

// No se controlan los errores en las peticiones que lleven esta cabecera (con cualquier valor)
const HTTP_HEADER_API_CAN_FAIL = 'Api-Can-Fail';

/** Set on a request whose caller shows its own error message, such as the login form. */
export const SKIP_ERROR_PRESENTATION = new HttpContextToken<boolean>(
  () => false
);

type ErrorPresentation = 'none' | 'authorization-warning' | 'generic';

export const errorPresentationForStatus = (
  status: number | undefined
): ErrorPresentation =>
  status === 401
    ? 'none'
    : status === 403
      ? 'authorization-warning'
      : 'generic';

export function setIgnoreErrors(headers: HttpHeaders) {
  return headers.append(HTTP_HEADER_API_CAN_FAIL, 'true');
}

/** The message for a failed backend request: legacy validation fields, or the translated problem detail. */
function displayedMessage(translate: TranslateService, error: any): string {
  const validationErrors =
    error?.error?.message === 'VALIDATION' && error.error.errors;
  if (!validationErrors) {
    return translateBackendError(translate, error);
  }
  const fields = Object.keys(validationErrors).map((field) =>
    field.replace(/\[\d+\]/, '[]').replace(/^update\./, 'create.')
  );
  return `${translate.instant('error.validation-legacy')} ${fields.join(', ')}`;
}

@Injectable()
export class ErrorHandlerInterceptor implements HttpInterceptor {
  constructor(private injector: Injector) {}

  intercept(
    req: HttpRequest<unknown>,
    next: HttpHandler
  ): Observable<HttpEvent<unknown>> {
    const shouldIgnoreErrors =
      req.headers.has(HTTP_HEADER_API_CAN_FAIL) ||
      req.context.get(SKIP_ERROR_PRESENTATION);

    // Skip asset and non-API requests so APP_INITIALIZER does not create a circular dependency.
    if (!isSitmunBackendApiUrl(req.url) || req.url.includes('/assets/')) {
      return next.handle(req);
    } else {
      return next.handle(req).pipe(
        catchError((error: any) => {
          try {
            // Lazily get services to avoid circular dependency
            const errorTrackingService =
              this.injector.get(ErrorTrackingService);

            const errorMessage =
              error?.error?.message || error?.message || 'HTTP request failed';
            const httpStatus = error?.status;
            const url = error?.url || req.url;

            const stackTrace = error?.stack || undefined;

            errorTrackingService.addError(errorMessage, 'http', {
              httpStatus,
              url,
              stackTrace,
              details: error.error || error
            });

            const presentation = errorPresentationForStatus(httpStatus);

            if (!shouldIgnoreErrors && presentation !== 'none') {
              const notificationService =
                this.injector.get(NotificationService);
              const translateService = this.injector.get(TranslateService);
              if (presentation === 'authorization-warning') {
                notificationService.warning(
                  translateService.instant('auth.accessDenied')
                );
              } else {
                notificationService.error(
                  displayedMessage(translateService, error)
                );
              }
            }
          } catch (injectionError) {
            // If we can't inject the services (circular dependency during init), log to console
            console.error(
              'ErrorHandlerInterceptor: Could not inject services',
              injectionError
            );
            console.error('Original HTTP error:', error);
          }

          return throwError(() => error);
        })
      );
    }
  }
}
