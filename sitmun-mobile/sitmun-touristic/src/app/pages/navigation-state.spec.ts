import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { pageServiceProviders } from '../../testing/sitmun-test-harness';
import { EventsPage } from './events/events.page';
import { FavitemsPage } from './favitems/favitems.page';
import { FavoritesPage } from './favorites/favorites.page';
import { ListPage } from './list/list.page';
import { MapPage } from './map/map.page';
import { MenuPage } from './menu/menu.page';
import { NearelementsPage } from './nearelements/nearelements.page';
import { NearmePage } from './nearme/nearme.page';
import { SchedulePage } from './schedule/schedule.page';

const rootNode = { id: 'root', children: ['n1'] };
const nodes = [{ id: 'n1', title: 'Node' }];
const taskNodes = [{ id: 'tn1', mapping: {}, action: '', viewMode: '' }];
const tasks = [{ id: 't1', url: '', parameters: {} }];
const parentData = { features: [{ id: 'f1' }], activeLayer: 'layer-1' };
const category = { id: 7 };
const features = [{ id: 'f2' }];

async function open(page: Type<unknown>, state: Record<string, unknown>): Promise<Record<string, unknown>> {
  TestBed.configureTestingModule({
    declarations: [page],
    providers: [...pageServiceProviders(), provideRouter([{ path: 'page', component: page }])],
  });
  const harness = await RouterTestingHarness.create();
  await TestBed.inject(Router).navigateByUrl('/page', { state });
  return harness.routeDebugElement!.componentInstance;
}

describe('pages read the navigation state they were opened with', () => {
  it.each([
    ['schedule', SchedulePage, { rootNode, taskNodes, tasks, parentData }, { rootNode, taskNode: taskNodes[0], task: tasks[0], parentData }],
    ['nearelements', NearelementsPage, { rootNode, taskNodes, tasks, parentData }, { rootNode, taskNode: taskNodes[0], task: tasks[0], parentData }],
    ['favorites', FavoritesPage, { rootNode, nodes }, { rootNode, nodes }],
    ['favitems', FavitemsPage, { category }, { category }],
    ['map', MapPage, { tasks, taskNodes, features, activeLayer: 'layer-2', parentData }, { searchTasks: tasks, searchNodes: taskNodes, features, activeLayer: 'layer-2' }],
    ['map from parent data', MapPage, { parentData }, { features: parentData.features, activeLayer: 'layer-1' }],
    ['list', ListPage, { rootNode, nodes }, { rootNode, nodes }],
    ['menu', MenuPage, { rootNode, nodes }, { rootNode, nodes }],
    ['events', EventsPage, { rootNode, taskNodes, tasks }, { rootNode, taskNodes, tasks }],
    ['nearme', NearmePage, { rootNode, nodes }, { rootNode, taskNodes: nodes }],
  ])('%s', async (_name, page, state, expected) => {
    expect(await open(page, state)).toEqual(expect.objectContaining(expected));
  });
});
