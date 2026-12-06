import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatTreeModule } from '@angular/material/tree';

import { of } from 'rxjs';

import { MapTreeComponent } from './map-tree.component';

describe('MapTreeComponent', () => {
  let component: MapTreeComponent;
  let fixture: ComponentFixture<MapTreeComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [ MapTreeComponent ],
      imports: [
        MatTreeModule,
      ]
    })
    .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(MapTreeComponent);
    component = fixture.componentInstance;
    component.getAll = () => of({ dataType: 'json', data: {} });
    component.allNewElements = {};
    fixture.detectChanges();
  });

  it('turns a JSON field into a root node', () => {
    load({place: 'Barcelona'});
    expect(renderedNodes()).toEqual([['place', '1', '0px', null]]);
  });

  function renderedNodes(): (string | null)[][] {
    fixture.detectChanges();
    return Array.from(fixture.nativeElement.querySelectorAll('mat-tree-node') as NodeListOf<HTMLElement>)
      .filter((node) => node.style.display !== 'none')
      .map((node) => [
        node.textContent!.trim(),
        node.getAttribute('aria-level'),
        node.style.paddingLeft,
        node.getAttribute('aria-expanded'),
      ]);
  }

  function load(data: unknown): void {
    component.getAll = () => of({dataType: 'json', data});
    component.getElements();
  }

  it('shows every node expanded and indented by depth', () => {
    load({a: {b: 'x', c: [1, 2]}, d: 'y'});
    expect(renderedNodes()).toEqual([
      ['a', '1', '0px', 'true'],
      ['b', '2', '40px', null],
      ['c', '2', '40px', 'true'],
      ['c[pos]', '3', '80px', null],
      ['c[pos]', '3', '80px', null],
      ['d', '1', '0px', null],
    ]);
  });

  it('emits the JSON path of a clicked or entered leaf', () => {
    load({a: {b: 'x', c: [1, 2]}});
    renderedNodes();
    const emitted: {path: string}[] = [];
    component.emitNode.subscribe((node: {path: string}) => emitted.push(node));
    const spans = fixture.nativeElement.querySelectorAll('mat-tree-node span') as NodeListOf<HTMLElement>;
    spans[1].click();
    spans[3].dispatchEvent(new KeyboardEvent('keyup', {key: 'Enter'}));
    expect(emitted.map((node) => node.path)).toEqual(['$.a.b', '$.a.c[pos]']);
  });

  it('replaces the tree when new data loads', () => {
    load({a: 'x'});
    renderedNodes();
    load({b: 'y'});
    expect(renderedNodes()).toEqual([['b', '1', '0px', null]]);
  });
});
