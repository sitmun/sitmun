import { CUSTOM_ELEMENTS_SCHEMA, Directive, Pipe, PipeTransform } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule, NG_VALUE_ACCESSOR, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { AlertController, Platform } from '@ionic/angular';

import { AuthorizationService } from '@app/services/authorization.service';
import { DatabaseService } from '@app/services/database.service';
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
  transform(key: string, params?: Record<string, string>) {
    return params ? `${key} ${Object.values(params).join(' ')}` : key;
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

const SAVED = 'https://sitmun.example/backend';

async function setup(saved = SAVED) {
  const database = {
    initPublicDatabase: jest.fn().mockResolvedValue(undefined),
    getInstances: jest.fn().mockResolvedValue([{ instance: saved }]),
    insertInstance: jest.fn().mockResolvedValue(undefined),
  };
  const loginService = { logout: jest.fn(), login: jest.fn().mockResolvedValue(false) };
  TestBed.configureTestingModule({
    declarations: [HomePage, TranslateStubPipe, IonValueStub],
    imports: [FormsModule, ReactiveFormsModule],
    schemas: [CUSTOM_ELEMENTS_SCHEMA],
    providers: [
      { provide: Platform, useValue: { ready: () => new Promise(() => undefined) } },
      { provide: AlertController, useValue: {} },
      { provide: Router, useValue: { navigate: jest.fn() } },
      { provide: AuthorizationService, useValue: {} },
      { provide: DatabaseService, useValue: database },
      { provide: LoginService, useValue: loginService },
      {
        provide: NetworkService,
        useValue: { getStatus: jest.fn().mockResolvedValue(true), addListener: jest.fn() },
      },
      {
        provide: LanguageService,
        useValue: { loadLang: () => ({}), subscribeLang: jest.fn(), unsubscribeLang: jest.fn() },
      },
    ],
  });
  const fixture = TestBed.createComponent(HomePage);
  const page = fixture.componentInstance;
  fixture.detectChanges();
  await page.initialice();
  fixture.detectChanges();
  return { fixture, page, database, loginService };
}

describe('HomePage instance address (#640)', () => {
  it('shows the host of the instance in use on the login form', async () => {
    const { fixture } = await setup();
    const shown: HTMLElement = fixture.nativeElement.querySelector('#login-instance');
    expect(shown?.textContent).toContain('sitmun.example');
  });

  it('refuses to save a plain http address and keeps the dialog open', async () => {
    const { fixture, page, database } = await setup();
    page.openInstance();
    page.instanceDraft = 'http://sitmun.example/backend';

    await page.saveInstance();

    expect(database.insertInstance).not.toHaveBeenCalled();
    expect(page.isModalOpen).toBe(true);
    expect(page.instanceErrorKey).toBe('home.instanceInsecure');
    expect(page.loginForm.value.instance).toBe(SAVED);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#login-instance')?.textContent).toContain(
      'sitmun.example',
    );
  });

  it('saves an https address and shows its host', async () => {
    const { fixture, page, database } = await setup();
    page.openInstance();
    page.instanceDraft = ' https://other.example/backend ';

    await page.saveInstance();
    fixture.detectChanges();

    expect(database.insertInstance).toHaveBeenCalledWith('https://other.example/backend');
    expect(page.isModalOpen).toBe(false);
    expect(fixture.nativeElement.querySelector('#login-instance')?.textContent).toContain(
      'other.example',
    );
  });

  it('drops an edit when the dialog closes without Registrar', async () => {
    const { page, database } = await setup();
    page.openInstance();
    page.instanceDraft = 'https://typo.example/backend';

    page.closeModal();
    page.openInstance();

    expect(page.instanceDraft).toBe(SAVED);
    expect(page.instanceDB).toBe(SAVED);
    expect(database.insertInstance).not.toHaveBeenCalled();
  });

  it('does not send the password to a saved plain http instance', async () => {
    const { page, loginService } = await setup('http://sitmun.example/backend');
    page.loginForm.patchValue({ user: 'editor', password: 'secret' });

    await page.access();

    expect(loginService.login).not.toHaveBeenCalled();
    expect(page.loginError).toBe(true);
    expect(page.errorMsgKey).toBe('home.instanceInsecure');
  });
});
