import { HashLocationStrategy, LocationStrategy, NgOptimizedImage } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatIconModule } from '@angular/material/icon';
import { Router, ActivatedRoute, RouterModule, provideRouter } from '@angular/router';

import { AuthenticationService } from '@auth/services/authentication.service';
import { TranslatePipe, TranslateService, provideTranslateService } from '@ngx-translate/core';
import { FormFieldInputComponent } from '@ui/components/form-field-input/form-field-input.component';
import { PrimaryButtonComponent } from '@ui/components/primary-button/primary-button.component';
import { SecondaryButtonComponent } from '@ui/components/secondary-button/secondary-button.component';
import { of, throwError } from 'rxjs';

import { NotificationService } from '@app/notifications/services/NotificationService';

import { LoginComponent } from './login.component';

describe('LoginComponent', () => {
  let component: LoginComponent;
  let fixture: ComponentFixture<LoginComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        TranslatePipe,
        NgOptimizedImage,
        MatIconModule
      ],
      declarations: [
        LoginComponent,
        PrimaryButtonComponent,
        SecondaryButtonComponent,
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
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParams: {} } }
        },
        {
          provide: AuthenticationService,
          useValue: {
            login: jest.fn(),
            isLoggedIn: jest.fn(),
            getAuthConfig: jest.fn(),
            getAuthMethods: jest.fn().mockReturnValue(of([])),
            getLoggedDetails: jest.fn(),
            rememberReturnUrl: jest.fn(),
            retainReturnUrl: jest.fn(),
            initOidcAuth: jest.fn(),
            loginRedirect: jest.fn()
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
    }).compileComponents();

    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('keeps the shared map when the external login starts', () => {
    const route = TestBed.inject(ActivatedRoute);
    route.snapshot.queryParams['redirect-after-login'] =
      '/user/map/12/4?mapState=tok';
    const auth = TestBed.inject(AuthenticationService) as unknown as {
      rememberReturnUrl: jest.Mock;
      initOidcAuth: jest.Mock;
    };

    component.initAuth('oidc-provider');

    expect(auth.rememberReturnUrl).toHaveBeenCalledWith(
      '/user/map/12/4?mapState=tok'
    );
    expect(auth.initOidcAuth).toHaveBeenCalledWith('oidc-provider');
  });

  it('publicDashboard navigates to the public dashboard URL', () => {
    const router = TestBed.inject(Router) as jest.Mocked<Router>;
    component.publicDashboard();
    expect(router.navigateByUrl).toHaveBeenCalledWith(
      expect.stringContaining('public')
    );
  });

  it('publicDashboard does not call any auth-clearing method', () => {
    const authService = TestBed.inject(AuthenticationService) as jest.Mocked<AuthenticationService<unknown>>;
    component.publicDashboard();
    expect(authService.login).not.toHaveBeenCalled();
  });

  it('shows a session-expired notification when session-expired=true is in query params', async () => {
    const notificationService = TestBed.inject(NotificationService) as jest.Mocked<NotificationService>;

    await TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [TranslatePipe, NgOptimizedImage, MatIconModule],
      declarations: [
        LoginComponent,
        PrimaryButtonComponent,
        SecondaryButtonComponent,
        FormFieldInputComponent
      ],
      providers: [
      provideTranslateService(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigate: jest.fn(), navigateByUrl: jest.fn() } },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParams: { 'session-expired': 'true' } } }
        },
        {
          provide: AuthenticationService,
          useValue: {
            login: jest.fn(),
            isLoggedIn: jest.fn().mockReturnValue(false),
            getAuthConfig: jest.fn(),
            getAuthMethods: jest.fn().mockReturnValue(of([])),
            getLoggedDetails: jest.fn(),
            retainReturnUrl: jest.fn(),
            loginRedirect: jest.fn()
          }
        },
        {
          provide: NotificationService,
          useValue: notificationService
        }
      ]
    }).compileComponents();

    const f = TestBed.createComponent(LoginComponent);
    f.detectChanges();
    await f.whenStable();

    expect(notificationService.warning).toHaveBeenCalled();
  });

  it('shows a translated error notification when login returns 401', () => {
    const authService = TestBed.inject(AuthenticationService) as jest.Mocked<
      AuthenticationService<unknown>
    >;
    const notificationService = TestBed.inject(
      NotificationService
    ) as jest.Mocked<NotificationService>;
    const translate = TestBed.inject(TranslateService);
    jest.spyOn(authService, 'login').mockReturnValue(
      throwError(() => ({ status: 401 }))
    );
    jest
      .spyOn(translate, 'instant')
      .mockImplementation((key) =>
        key === 'loginPage.incorrectLogin' ? 'Incorrect access data' : key
      );

    component.authenticationRequest = {
      username: 'wrong',
      password: 'secret'
    };
    component.login();

    expect(notificationService.error).toHaveBeenCalledWith(
      'Incorrect access data'
    );
    expect(component.authenticationRequest.password).toBe('');
  });

  it('shows the translated problem message when the login limit refuses the attempt', () => {
    const authService = TestBed.inject(AuthenticationService) as jest.Mocked<
      AuthenticationService<unknown>
    >;
    const notificationService = TestBed.inject(
      NotificationService
    ) as jest.Mocked<NotificationService>;
    const translate = TestBed.inject(TranslateService);
    jest.spyOn(authService, 'login').mockReturnValue(
      throwError(() => ({
        status: 429,
        error: { type: 'https://sitmun.org/problems/too-many-requests' }
      }))
    );
    jest
      .spyOn(translate, 'instant')
      .mockImplementation((key) =>
        key === 'error.too-many-requests' ? 'Too many failed login attempts' : key
      );

    component.authenticationRequest = { username: 'admin', password: 'secret' };
    component.login();

    expect(notificationService.error).toHaveBeenCalledWith(
      'Too many failed login attempts'
    );
  });

  // The packaged viewer has hash addresses; the development server does not.
  it('links to password recovery with the address style of the application', async () => {
    const authentication = TestBed.inject(AuthenticationService);
    const notifications = TestBed.inject(NotificationService);
    await TestBed.resetTestingModule()
      .configureTestingModule({
        imports: [TranslatePipe, NgOptimizedImage, MatIconModule, RouterModule],
        declarations: [
          LoginComponent,
          PrimaryButtonComponent,
          SecondaryButtonComponent,
          FormFieldInputComponent
        ],
        providers: [
          provideTranslateService(),
          provideHttpClient(),
          provideHttpClientTesting(),
          provideRouter([]),
          { provide: LocationStrategy, useClass: HashLocationStrategy },
          { provide: AuthenticationService, useValue: authentication },
          { provide: NotificationService, useValue: notifications }
        ]
      })
      .compileComponents();
    const login = TestBed.createComponent(LoginComponent);
    login.detectChanges();

    const link = login.nativeElement.querySelector('form a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('#/auth/forgot-password');
  });
});
