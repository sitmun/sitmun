jest.mock('zone.js', () => ({}));

describe('crypto.randomUUID polyfill', () => {
  // randomUUID lives on Crypto.prototype; an own property shadows it and delete restores it.
  const shadowRandomUUID = (value: unknown) =>
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      value,
      configurable: true,
      writable: true
    });

  afterEach(() => {
    delete (globalThis.crypto as { randomUUID?: unknown }).randomUUID;
    jest.restoreAllMocks();
  });

  it('installs a v4 UUID built from crypto.getRandomValues when randomUUID is missing', async () => {
    shadowRandomUUID(undefined);
    const getRandomValues = jest.spyOn(globalThis.crypto, 'getRandomValues');
    const mathRandom = jest.spyOn(Math, 'random');

    await jest.isolateModulesAsync(async () => {
      await import('./polyfills');
    });
    const ids = Array.from({ length: 50 }, () =>
      globalThis.crypto.randomUUID()
    );

    for (const id of ids) {
      expect(id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
      );
    }
    expect(new Set(ids).size).toBe(ids.length);
    expect(getRandomValues).toHaveBeenCalledTimes(ids.length);
    expect(mathRandom).not.toHaveBeenCalled();
  });

  it('keeps the native randomUUID when the browser has one', async () => {
    const native = jest.fn(() => '00000000-0000-4000-8000-000000000000');
    shadowRandomUUID(native);

    await jest.isolateModulesAsync(async () => {
      await import('./polyfills');
    });

    expect(globalThis.crypto.randomUUID).toBe(native);
  });
});
