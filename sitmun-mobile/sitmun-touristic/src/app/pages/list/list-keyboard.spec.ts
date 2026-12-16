import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ListPage } from './list.page';

describe('ListPage keyboard access', () => {
  let fixture: ComponentFixture<ListPage>;
  let page: ListPage;
  let host: HTMLElement;

  const press = (el: Element, key: string) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    el.dispatchEvent(event);
    return event;
  };

  beforeEach(() => {
    fixture = TestBed.createComponent(ListPage);
    page = fixture.componentInstance;
    page.nodes = [{ id: 'n1', title: 'Beaches', image: 'beach.jpg' } as any];
    jest.spyOn(page, 'nextPage').mockResolvedValue(undefined);
    jest.spyOn(page, 'startPage').mockResolvedValue(undefined);
    fixture.detectChanges();
    host = fixture.nativeElement;
  });

  const homeButton = () =>
    [...host.querySelectorAll('.vertical-btn')].find((el) =>
      el.querySelector('ion-icon[name="home"]'),
    )!;

  it('makes every clickable element a focusable button', () => {
    const clickables = [...host.querySelectorAll('.list-item, .list-img-container'), homeButton()];
    clickables.forEach((el) => {
      expect(el.getAttribute('role')).toBe('button');
      expect(el.getAttribute('tabindex')).toBe('0');
    });
  });

  it('opens a list item with Enter', () => {
    press(host.querySelector('.list-item')!, 'Enter');
    expect(page.nextPage).toHaveBeenCalledWith('n1');
  });

  it('opens the item image with Space and not the item', () => {
    const event = press(host.querySelector('.list-img-container')!, ' ');
    expect(event.defaultPrevented).toBe(true);
    expect(page.isModalOpen).toBe(true);
    expect(page.imageModal).toBe('beach.jpg');
    expect(page.nextPage).not.toHaveBeenCalled();
  });

  it('goes home from the footer with Enter and Space', () => {
    const home = homeButton();
    press(home, 'Enter');
    press(home, ' ');
    expect(page.startPage).toHaveBeenCalledTimes(2);
  });
});
