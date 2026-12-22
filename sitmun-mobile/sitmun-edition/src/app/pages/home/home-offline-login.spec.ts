import { CUSTOM_ELEMENTS_SCHEMA, Directive, Pipe, PipeTransform } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule, NG_VALUE_ACCESSOR, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { AlertController, Platform } from '@ionic/angular';

import { DatabaseService } from '@app/services/database.service';
import { InstancesService } from '@app/services/instances.service';
import { LanguageService } from '@app/services/language.service';
import { LoginService } from '@app/services/login.service';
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

const INSTANCE = 'https://sitmun.example/backend';
const jwt = `e30.${btoa(JSON.stringify({ exp: Date.now() / 1000 + 3600 }))}.sig`;

function setup() {
  const saved = new Map<string, unknown>();
  const database = {
    insertUserLogin: jest.fn().mockResolvedValue(undefined),
    initUserDatabase: jest.fn().mockResolvedValue(undefined),
    logoutUser: jest.fn().mockResolvedValue(undefined),
    saveOfflinePassword: jest.fn(async (user: string, password: unknown) => void saved.set(user, password)),
    getOfflinePassword: jest.fn(async (user: string) => saved.get(user) ?? null),
  };
  TestBed.configureTestingModule({
    declarations: [HomePage, TranslateStubPipe, IonValueStub],
    imports: [FormsModule, ReactiveFormsModule],
    schemas: [CUSTOM_ELEMENTS_SCHEMA],
    providers: [
      LoginService,
      { provide: InstancesService, useValue: { getInstanceUrl: async () => INSTANCE } },
      { provide: Platform, useValue: { ready: () => new Promise(() => undefined) } },
      { provide: AlertController, useValue: {} },
      { provide: Router, useValue: { navigate: jest.fn() } },
      { provide: DatabaseService, useValue: database },
      { provide: NetworkService, useValue: {} },
      {
        provide: LanguageService,
        useValue: { loadLang: () => ({}), subscribeLang: jest.fn(), unsubscribeLang: jest.fn() },
      },
    ],
  });
  jest.spyOn(TestBed.inject(LoginService) as any, 'request').mockImplementation(async (...args: unknown[]) => {
    const [options, callback] = args as [{ url: string }, (resp: unknown) => unknown];
    return callback({
      status: 200,
      data: options.url.endsWith('/proxy') ? { proxy_token: 'proxy' } : { access_token: jwt },
    });
  });
  const fixture = TestBed.createComponent(HomePage);
  const page = fixture.componentInstance;
  fixture.detectChanges();
  page.instanceDB = INSTANCE;

  const enter = async (user: string | null, password: string | null) => {
    page.loginForm.setValue({ instance: INSTANCE, user, password });
    await page.access();
    fixture.detectChanges();
  };
  const goOffline = async () => {
    database.initUserDatabase.mockClear();
    page.updateNetworkStatus(false);
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const element = (selector: string): HTMLElement => fixture.nativeElement.querySelector(selector);
  return { fixture, page, database, saved, enter, goOffline, element };
}

describe('HomePage offline login (#639)', () => {
  it('opens the database with the password of the last online login', async () => {
    const { page, database, enter, goOffline } = setup();
    await enter('editor', 'secret');
    await goOffline();

    await enter('editor', 'secret');

    expect(page.loginError).toBe(false);
    expect(database.initUserDatabase).toHaveBeenCalledWith('editor');
  });

  it.each([
    ['a wrong password', 'editor', 'wrong'],
    ['no password', 'editor', null],
    ['no user', null, 'secret'],
    ['a user who never logged in online here', 'other', 'secret'],
  ])('opens no database with %s', async (_case, user, password) => {
    const { database, enter, goOffline } = setup();
    await enter('editor', 'secret');
    await goOffline();

    await enter(user, password);

    expect(database.initUserDatabase).not.toHaveBeenCalled();
  });

  it('says why a wrong offline password is refused', async () => {
    const { page, enter, goOffline } = setup();
    await enter('editor', 'secret');
    await goOffline();

    await enter('editor', 'wrong');

    expect(page.loginError).toBe(true);
    expect(page.errorMsgKey).toBe('home.offlineLoginError');
  });

  it('accepts only the newest password after it changed online', async () => {
    const { database, enter, goOffline } = setup();
    await enter('editor', 'old');
    await enter('editor', 'new');
    await goOffline();

    await enter('editor', 'old');
    expect(database.initUserDatabase).not.toHaveBeenCalled();

    await enter('editor', 'new');
    expect(database.initUserDatabase).toHaveBeenCalledTimes(1);
  });

  it('never stores the password itself, and salts equal passwords differently', async () => {
    const { saved, enter } = setup();
    await enter('editor', 'secret');
    await enter('other', 'secret');

    expect(saved.size).toBe(2);
    expect(JSON.stringify([...saved.values()])).not.toContain('secret');
    expect(saved.get('editor')).not.toEqual(saved.get('other'));
  });

  it('asks for user and password offline and does not list earlier users', async () => {
    const { fixture, goOffline, element } = setup();
    await goOffline();

    expect(element('ion-input#login-user')).not.toBeNull();
    expect(element('ion-input#login-password')).not.toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('editor');
  });

  it('disables ACCEDIR until there is a user and a password', async () => {
    const { fixture, page, goOffline, element } = setup();
    await goOffline();
    const disabled = () => (element('#login-access') as HTMLButtonElement).disabled;

    page.loginForm.patchValue({ user: 'editor' });
    fixture.detectChanges();
    expect(disabled()).toBe(true);

    page.loginForm.patchValue({ password: 'secret' });
    fixture.detectChanges();
    expect(disabled()).toBe(false);
  });
});
