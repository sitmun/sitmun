import { firstValueFrom } from 'rxjs';

import { ErrorTrackingService } from './error-tracking.service';

describe('ErrorTrackingService', () => {
  afterEach(() => jest.restoreAllMocks());

  async function idFor(random: number): Promise<string> {
    jest.spyOn(Date, 'now').mockReturnValue(1767225600000);
    jest.spyOn(Math, 'random').mockReturnValue(random);
    const service = new ErrorTrackingService();
    service.addError('boom', 'logger');
    const [entry] = await firstValueFrom(service.errors$);
    return entry.id;
  }

  it('builds the id from the time and nine base-36 random characters', async () => {
    expect(await idFor(0.123456789)).toBe('1767225600000-4fzzzxjyl');
  });

  it('keeps a short random part as it is', async () => {
    expect(await idFor(0.5)).toBe('1767225600000-i');
  });
});
