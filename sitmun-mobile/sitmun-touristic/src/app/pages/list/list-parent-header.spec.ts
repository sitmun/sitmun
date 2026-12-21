import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ListPage } from './list.page';

describe('ListPage parent node header', () => {
  let fixture: ComponentFixture<ListPage>;
  let page: ListPage;

  const render = (rootNode: any, isRoot = false) => {
    fixture = TestBed.createComponent(ListPage);
    page = fixture.componentInstance;
    page.rootNode = rootNode;
    page.isRoot = isRoot;
    page.nodes = [{ id: 'c1', title: 'Child', description: 'Child text' } as any];
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  const header = (host: HTMLElement) => host.querySelector('.parent-header');

  it('shows the parent title, image and description above the children', () => {
    const host = render({
      id: 'p1',
      title: 'Public transport',
      image: 'bus.jpg',
      description: 'Lines and timetables',
    });

    const h = header(host)!;
    expect(h).not.toBeNull();
    expect(h.querySelector('.parent-title')!.textContent!.trim()).toBe('Public transport');
    expect(h.querySelector('.parent-description')!.textContent!.trim()).toBe('Lines and timetables');
    expect((h.querySelector('ion-img.parent-img') as any).src).toBe('bus.jpg');
    expect(h.compareDocumentPosition(host.querySelector('.list-item')!))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('hides the image and description when the parent has none', () => {
    const h = header(render({ id: 'p1', title: 'Information', image: '', description: null }))!;
    expect(h.querySelector('.parent-title')!.textContent!.trim()).toBe('Information');
    expect(h.querySelector('.parent-img')).toBeNull();
    expect(h.querySelector('.parent-description')).toBeNull();
  });

  it('renders the description as text, not HTML', () => {
    const h = header(render({ id: 'p1', title: 'T', description: '<b>bold</b>' }))!;
    const d = h.querySelector('.parent-description')!;
    expect(d.querySelector('b')).toBeNull();
    expect(d.textContent!.trim()).toBe('<b>bold</b>');
  });

  it('shows no header at the top level of the tree', () => {
    const host = render({ id: 'root', title: 'Home', image: 'home.jpg', description: 'Top' }, true);
    expect(header(host)).toBeNull();
  });

  it('shows no header when the parent has nothing to show', () => {
    expect(header(render({ id: 'p1', title: '', image: '', description: '' }))).toBeNull();
  });
});
