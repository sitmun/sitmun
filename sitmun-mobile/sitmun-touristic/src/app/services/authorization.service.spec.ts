import { TestBed } from '@angular/core/testing';

import { AuthorizationService, Profile } from './authorization.service';

describe('AuthorizationService', () => {
  let service: AuthorizationService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(AuthorizationService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  describe('getPagesByProfile', () => {
    const profile = (): Profile => ({
      trees: [{
        id: 't1', title: 'Tree', image: '', type: 'touristic', rootNode: 'node/1',
        nodes: {
          'node/1': { title: 'Home', type: 'menu', children: ['node/2'] } as any,
          'node/2': { title: 'Transport', type: 'list', order: 1, children: ['node/3'] } as any,
          'node/3': { title: 'Bus', type: 'list', order: 1 } as any,
        },
      }],
      tasks: [],
    });

    it('marks the tree root page as the top level', () => {
      expect(service.getPagesByProfile(profile()).isRoot).toBe(true);
      expect(service.getPagesByProfile(profile(), 'node/1').isRoot).toBe(true);
    });

    it('does not mark a child page as the top level', () => {
      const data = service.getPagesByProfile(profile(), 'node/2');
      expect(data.rootNode.title).toBe('Transport');
      expect(data.isRoot).toBe(false);
    });
  });
});
