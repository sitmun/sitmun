import { instanceUrlError } from './instance-url.util';

describe('instanceUrlError (#640)', () => {
  it.each([
    'https://sitmun.example/backend',
    'HTTPS://sitmun.example',
    'http://localhost:9000/backend',
    'http://127.0.0.1:29241/backend',
    'http://10.0.2.2:8080/backend',
  ])('accepts %s', (url) => {
    expect(instanceUrlError(url)).toBeNull();
  });

  it.each(['http://sitmun.example/backend', 'http://192.168.1.10/backend', 'http://localhost.evil.example'])(
    'refuses plain http to %s',
    (url) => {
      expect(instanceUrlError(url)).toBe('home.instanceInsecure');
    },
  );

  it.each(['', 'sitmun.example', 'ftp://sitmun.example', 'https//sitmun.example'])(
    'refuses %p as not an address',
    (url) => {
      expect(instanceUrlError(url)).toBe('home.instanceInvalid');
    },
  );
});
