import { CUSTOM_ELEMENTS_SCHEMA, Directive, Pipe, PipeTransform } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule, NG_VALUE_ACCESSOR, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { AlertController, Platform } from '@ionic/angular';

import { AuthorizationService } from '@app/services/authorization.service';
import { DatabaseService } from '@app/services/database.service';
import { LanguageService } from '@app/services/language.service';
import { LoginService, TooManyLoginAttemptsError } from '@app/services/login.service';
import { NetworkService } from '@app/services/network.service';

import { HomePage } from './home.page';

jest.mock('@ionic/angular', () => ({
  AlertController: class {},
  Platform: class {},
}));

@Pipe({ name: 'translate', standalone: false })
class TranslateStubPipe implements PipeTransform {
  transform(key: string) {
    return key;
  }
}

// Stands in for IonicModule's value accessors on ion-input and ion-select.
@Directive({
  // eslint-disable-next-line @angular-eslint/directive-selector
  selector: '[formControlName],[ngModel]',
  standalone: false,
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: IonValueStub, multi: true }],
})
class IonValueStub {
  writeValue() {}
  registerOnChange() {}
  registerOnTouched() {}
}

function setup() {
  let finishLogin!: (ok: boolean) => void;
  const loginService = {
    logout: jest.fn(),
    login: jest.fn(() => new Promise<boolean>((resolve) => (finishLogin = resolve))),
  };
  const database = {
    initPublicDatabase: jest.fn().mockResolvedValue(undefined),
    getInstances: jest.fn().mockResolvedValue([{ instance: 'https://sitmun.example/backend' }]),
    insertUserLogin: jest.fn().mockResolvedValue(undefined),
    initUserDatabase: jest.fn().mockResolvedValue(undefined),
  };
  const router = { navigate: jest.fn() };
  TestBed.configureTestingModule({
    declarations: [HomePage, TranslateStubPipe, IonValueStub],
    imports: [FormsModule, ReactiveFormsModule],
    schemas: [CUSTOM_ELEMENTS_SCHEMA],
    providers: [
      { provide: Platform, useValue: { ready: () => new Promise(() => undefined) } },
      { provide: AlertController, useValue: {} },
      { provide: Router, useValue: router },
      { provide: AuthorizationService, useValue: {} },
      { provide: DatabaseService, useValue: database },
      { provide: LoginService, useValue: loginService },
      { provide: NetworkService, useValue: {} },
      {
        provide: LanguageService,
        useValue: { loadLang: () => ({}), subscribeLang: jest.fn(), unsubscribeLang: jest.fn() },
      },
    ],
  });
  const fixture = TestBed.createComponent(HomePage);
  const page = fixture.componentInstance;
  fixture.detectChanges();
  page.instanceDB = 'https://sitmun.example/backend';
  page.loginForm.setValue({
    instance: page.instanceDB,
    user: 'editor',
    password: 'secret',
  });
  const button = (): HTMLElement => fixture.nativeElement.querySelector('#login-access');
  return { fixture, page, loginService, router, button, finish: (ok: boolean) => finishLogin(ok) };
}

describe('HomePage login in progress (#644)', () => {
  it('ignores a second ACCEDIR while the first login runs and disables the button', async () => {
    const { fixture, page, loginService, router, button, finish } = setup();

    const first = page.access();
    const second = page.access();
    fixture.detectChanges();

    expect(loginService.login).toHaveBeenCalledTimes(1);
    expect((button() as HTMLButtonElement).disabled).toBe(true);
    expect(button().querySelector('ion-spinner')).not.toBeNull();

    finish(true);
    await Promise.all([first, second]);
    fixture.detectChanges();

    expect(router.navigate).toHaveBeenCalledTimes(1);
    expect((button() as HTMLButtonElement).disabled).toBe(false);
  });

  it('enables ACCEDIR again after a failed login', async () => {
    const { fixture, page, loginService, button, finish } = setup();

    const first = page.access();
    finish(false);
    await first;
    fixture.detectChanges();

    expect(page.loginError).toBe(true);
    expect((button() as HTMLButtonElement).disabled).toBe(false);
    expect(button().querySelector('ion-spinner')).toBeNull();

    void page.access();
    expect(loginService.login).toHaveBeenCalledTimes(2);
  });

  it('says the attempt limit refused the login, not that the password is wrong', async () => {
    const { page, loginService } = setup();
    loginService.login.mockImplementationOnce(() => Promise.reject(new TooManyLoginAttemptsError()));

    await page.access();

    expect(page.loginError).toBe(true);
    expect(page.errorMsgKey).toBe('home.tooManyAttempts');
  });
});
