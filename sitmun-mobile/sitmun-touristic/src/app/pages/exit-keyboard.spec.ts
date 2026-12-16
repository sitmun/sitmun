import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { DetailedlistPage } from './detailedlist/detailedlist.page';
import { EventsPage } from './events/events.page';
import { FavitemsPage } from './favitems/favitems.page';
import { FavoritesPage } from './favorites/favorites.page';
import { GalleryPage } from './gallery/gallery.page';
import { ListPage } from './list/list.page';
import { MapPage } from './map/map.page';
import { MenuPage } from './menu/menu.page';
import { NearelementsPage } from './nearelements/nearelements.page';
import { NearmePage } from './nearme/nearme.page';
import { RoutesPage } from './routes/routes.page';
import { SchedulePage } from './schedule/schedule.page';

const press = (el: Element, key: string) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  el.dispatchEvent(event);
  return event;
};

describe.each<[string, Type<unknown>]>([
  ['detailedlist', DetailedlistPage],
  ['events', EventsPage],
  ['favitems', FavitemsPage],
  ['favorites', FavoritesPage],
  ['gallery', GalleryPage],
  ['list', ListPage],
  ['map', MapPage],
  ['menu', MenuPage],
  ['nearelements', NearelementsPage],
  ['nearme', NearmePage],
  ['routes', RoutesPage],
  ['schedule', SchedulePage],
])('%s footer Exit', (_name, page) => {
  let exit: HTMLElement;
  let navigate: jest.SpyInstance;

  beforeEach(() => {
    const fixture = TestBed.createComponent(page);
    navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture.detectChanges();
    exit = (fixture.nativeElement as HTMLElement)
      .querySelector('ion-icon[name="exit-outline"]')!
      .closest('.vertical-btn')!;
  });

  it('is a focusable button', () => {
    expect(exit.getAttribute('role')).toBe('button');
    expect(exit.getAttribute('tabindex')).toBe('0');
  });

  it('goes to / with Enter and Space', () => {
    press(exit, 'Enter');
    const space = press(exit, ' ');
    expect(space.defaultPrevented).toBe(true);
    expect(navigate.mock.calls).toEqual([[['/']], [['/']]]);
  });

  it('goes to / on click', () => {
    exit.click();
    expect(navigate).toHaveBeenCalledWith(['/']);
  });
});
