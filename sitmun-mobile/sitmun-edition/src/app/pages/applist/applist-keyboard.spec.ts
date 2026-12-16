import { CUSTOM_ELEMENTS_SCHEMA, Pipe, PipeTransform } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { AnimationController, ToastController } from '@ionic/angular';

import { AuthorizationService } from '@app/services/authorization.service';
import { DatabaseService } from '@app/services/database.service';
import { LanguageService } from '@app/services/language.service';
import { LoginService } from '@app/services/login.service';
import { NetworkService } from '@app/services/network.service';

import { ApplistPage } from './applist.page';

jest.mock('@ionic/angular', () => ({
  AnimationController: class {},
  ToastController: class {},
}));
jest.mock('@capacitor/filesystem', () => ({ Filesystem: {}, Directory: {} }));

@Pipe({ name: 'translate', standalone: false })
class TranslateStubPipe implements PipeTransform {
  transform(key: string) {
    return key;
  }
}

describe('ApplistPage keyboard access', () => {
  it('opens an application from its name with Enter and Space', () => {
    TestBed.configureTestingModule({
      declarations: [ApplistPage, TranslateStubPipe],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
      providers: [
        LanguageService,
        AuthorizationService,
        NetworkService,
        DatabaseService,
        LoginService,
        { provide: Router, useValue: {} },
        { provide: AnimationController, useValue: {} },
        { provide: ToastController, useValue: {} },
      ].map((p) => ('provide' in p ? p : { provide: p, useValue: {} })),
    });
    const fixture = TestBed.createComponent(ApplistPage);
    const page = fixture.componentInstance;
    page.applications = [{ id: 1, title: 'Roads', layersSizeBytes: 0 }];
    const mapPage = jest.spyOn(page, 'mapPage').mockResolvedValue(undefined);
    fixture.detectChanges();

    const name: HTMLElement = fixture.nativeElement.querySelector('.item-data');
    expect(name.getAttribute('role')).toBe('button');
    expect(name.getAttribute('tabindex')).toBe('0');

    name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    name.dispatchEvent(space);

    expect(mapPage).toHaveBeenCalledTimes(2);
    expect(space.defaultPrevented).toBe(true);
  });
});
