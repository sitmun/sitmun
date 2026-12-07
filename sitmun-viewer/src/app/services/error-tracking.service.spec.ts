import { firstValueFrom } from 'rxjs';

import { ErrorTrackingService } from './error-tracking.service';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('ErrorTrackingService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('gives each error a distinct v4 UUID without Math.random', async () => {
    const mathRandom = jest.spyOn(Math, 'random');
    const service = new ErrorTrackingService();
    service.addError('first', 'logger');
    service.addError('second', 'logger');

    const ids = (await firstValueFrom(service.errors$)).map((entry) => entry.id);

    expect(ids).toHaveLength(2);
    ids.forEach((id) => expect(id).toMatch(UUID_V4));
    expect(new Set(ids).size).toBe(2);
    expect(mathRandom).not.toHaveBeenCalled();
  });
});
