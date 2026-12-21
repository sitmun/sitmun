import { readFileSync } from 'fs';
import { join } from 'path';

import { TestBed } from '@angular/core/testing';
import { FormBuilder } from '@angular/forms';
import { Router } from '@angular/router';

import { AlertController, Platform } from '@ionic/angular';

import { App } from '@capacitor/app';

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
jest.mock('@capacitor/app', () => ({ App: { exitApp: jest.fn() } }));

const english = JSON.parse(
  readFileSync(join(__dirname, '../../../assets/i18n/en.json'), 'utf8'),
) as Record<string, Record<string, string>>;

function lookup(key: string): string {
  const [group, name] = key.split('.');
  return english[group][name];
}

interface AlertButton {
  text: string;
  handler: () => void;
}

describe('HomePage exit dialog (#643)', () => {
  it('uses the chosen language and exits the app from its exit button', async () => {
    let options: { header: string; message: string; buttons: AlertButton[] } | undefined;
    const alertController = {
      create: jest.fn(async (opts) => {
        options = opts;
        return { present: jest.fn() };
      }),
    };
    TestBed.configureTestingModule({
      providers: [
        HomePage,
        FormBuilder,
        { provide: Platform, useValue: { ready: () => new Promise(() => undefined) } },
        { provide: AlertController, useValue: alertController },
        { provide: Router, useValue: {} },
        { provide: AuthorizationService, useValue: {} },
        { provide: DatabaseService, useValue: {} },
        { provide: LoginService, useValue: {} },
        { provide: NetworkService, useValue: {} },
        {
          provide: LanguageService,
          useValue: {
            loadLang: (labels: Record<string, string>) =>
              Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, lookup(v)])),
            subscribeLang: jest.fn(),
            unsubscribeLang: jest.fn(),
          },
        },
      ],
    });
    const page = TestBed.inject(HomePage);
    page.ngOnInit();

    await page.showExitMessage();

    expect(options?.header).toBe('Exit');
    expect(options?.message).toBe('Exit the application?');
    expect(options?.buttons.map((b) => b.text)).toEqual(['Exit', 'Continue']);

    options?.buttons[0].handler();
    expect(App.exitApp).toHaveBeenCalledTimes(1);
  });
});
