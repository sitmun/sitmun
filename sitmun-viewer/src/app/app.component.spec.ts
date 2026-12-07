import { of } from 'rxjs';

import { AppComponent } from './app.component';
import { AuthenticationService } from './auth/services/authentication.service';
import { LanguageService } from './services/language.service';

const V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('AppComponent device id', () => {
  const createComponent = () =>
    new AppComponent(
      { loadUserLanguage: () => of(undefined) } as unknown as LanguageService,
      {} as AuthenticationService<unknown>
    );

  beforeEach(() => localStorage.clear());

  afterEach(() => {
    delete (globalThis.crypto as { randomUUID?: unknown }).randomUUID;
    jest.restoreAllMocks();
  });

  it('stores a v4 id when crypto.randomUUID is missing, as over plain HTTP', () => {
    // randomUUID lives on Crypto.prototype; an own property shadows it and delete restores it.
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      value: undefined,
      configurable: true,
      writable: true
    });
    const mathRandom = jest.spyOn(Math, 'random');

    createComponent();

    expect(localStorage.getItem('deviceId')).toMatch(V4);
    expect(mathRandom).not.toHaveBeenCalled();
  });

  it('keeps an existing device id', () => {
    localStorage.setItem('deviceId', 'saved-id');

    createComponent();

    expect(localStorage.getItem('deviceId')).toBe('saved-id');
  });
});
