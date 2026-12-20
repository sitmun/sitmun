import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { environment } from '@environments/environment';

import { SearchTypeCheckReport, SearchTypeCheckService } from './search-type-check.service';

describe('SearchTypeCheckService', () => {
  let service: SearchTypeCheckService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(SearchTypeCheckService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('posts the settings as they stand, with the task and whose view to check', async () => {
    const settings = { layer: { sitmunRef: 'layer', id: 9 }, queryProperties: { firstQueryWord: ['nom'] } };
    const report: SearchTypeCheckReport = {
      roles: [{ id: 1, name: 'Editors' }],
      territories: [{ id: 4, name: 'Girona' }],
      types: { placeName: { state: 'sent', reasons: [], checkedAs: { roleId: 1, territoryId: 4 }, reach: { pairs: 1, readable: 1 } } },
    };

    const answer = service.check(24, { placeName: settings }, { roleId: 1, territoryId: 4 });
    const request = http.expectOne(`${environment.apiBaseURL}/api/search-types/check`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ taskId: 24, types: { placeName: settings }, as: { roleId: 1, territoryId: 4 } });
    request.flush(report);

    await expect(answer).resolves.toEqual(report);
  });

  it('sends no task and no pair for a task not saved yet', () => {
    void service.check(undefined, {});
    const request = http.expectOne(`${environment.apiBaseURL}/api/search-types/check`);
    expect(request.request.body).toEqual({ taskId: null, types: {}, as: null });
    request.flush({ roles: [], territories: [], types: {} });
  });
});
