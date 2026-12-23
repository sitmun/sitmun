import { InstancesService } from './instances.service';
import { LoginService, SessionExpiredError } from './login.service';
import { MapRequestsService } from './map-requests.service';

const PROXY = 'https://gw.example.com/middleware/proxy/1/2/WMS/3/4';
const flush = async () => {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
};

/** Records what the map library's XMLHttpRequest sends. */
class FakeXhr {
  static readonly DONE = 4;
  static sent: { url: string; headers: Record<string, string>; body: unknown }[] = [];
  readyState = 0;
  private url = '';
  private headers: Record<string, string> = {};
  open(_method: string, url: string) {
    this.url = url;
    this.readyState = 1;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send(body?: unknown) {
    FakeXhr.sent.push({ url: this.url, headers: this.headers, body });
  }
}

describe('MapRequestsService', () => {
  const nativeXhr = window.XMLHttpRequest;
  const nativeSrc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
  const nativeDecode = HTMLImageElement.prototype.decode;
  let accessToken: string;
  let login: { getAccessToken: jest.Mock; getFreshProxyToken: jest.Mock };
  let fetchMock: jest.Mock;
  let service: MapRequestsService;

  const xhr = (url: string, method = 'GET') => {
    const request = new window.XMLHttpRequest();
    request.open(method, url);
    request.send();
    return request;
  };
  const image = (url: string) => {
    const img = document.createElement('img');
    img.src = url;
    return img;
  };

  beforeEach(async () => {
    FakeXhr.sent = [];
    (window as any).XMLHttpRequest = FakeXhr;
    HTMLImageElement.prototype.decode = jest.fn().mockResolvedValue(undefined);
    fetchMock = jest.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(['png']) });
    (globalThis as any).fetch = fetchMock;
    URL.createObjectURL = jest.fn(() => 'blob:tile');
    URL.revokeObjectURL = jest.fn();
    accessToken = 'access-a';
    login = {
      getAccessToken: jest.fn(() => accessToken),
      getFreshProxyToken: jest.fn().mockResolvedValue('proxy-a'),
    };
    service = new MapRequestsService(
      login as unknown as LoginService,
      { getMiddlewareBaseUrl: async () => 'https://gw.example.com/middleware' } as InstancesService
    );
    await service.start();
  });

  afterEach(() => {
    window.XMLHttpRequest = nativeXhr;
    Object.defineProperty(HTMLImageElement.prototype, 'src', nativeSrc);
    HTMLImageElement.prototype.decode = nativeDecode;
  });

  it.each([
    ['WMS capabilities', `${PROXY}?service=WMS&request=GetCapabilities`],
    ['WMTS capabilities', `${PROXY.replace('WMS', 'WMTS')}?service=WMTS&request=GetCapabilities`],
    ['WFS features', `${PROXY.replace('WMS', 'WFS')}?service=WFS&request=GetFeature`],
    ['feature info', `${PROXY}?service=WMS&request=GetFeatureInfo`],
  ])('sends the login with %s', async (_name, url) => {
    xhr(url);
    await flush();
    expect(FakeXhr.sent).toEqual([{ url, headers: { Authorization: 'Bearer proxy-a' }, body: undefined }]);
  });

  it.each([
    ['tile', `${PROXY}?request=GetTile`],
    ['WMS picture', `${PROXY}?request=GetMap`],
    ['legend', `${PROXY}?request=GetLegendGraphic`],
  ])('loads a %s with the login and without it in the address', async (_name, url) => {
    const img = image(url);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(url, { headers: { Authorization: 'Bearer proxy-a' } });
    expect(img.src).toBe('blob:tile');
    img.dispatchEvent(new Event('load'));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:tile');
  });

  it.each([
    'https://tiles.example.org/middleware/proxy/1/2/WMS/3/4?request=GetMap',
    'https://gw.example.com.evil.example/middleware/proxy/1',
    'https://gw.example.com/middleware-other/proxy/1',
    'https://gw.example.com/middleware/../other',
    'http://gw.example.com/middleware/proxy/1',
    'http://localhost:8080/background.mbtiles',
    'assets/icon.png',
    'data:image/png;base64,AAAA',
  ])('never sends the login to %s', async (url) => {
    xhr(url);
    const img = image(url);
    await flush();
    expect(FakeXhr.sent).toEqual([{ url, headers: {}, body: undefined }]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(img.getAttribute('src')).toBe(url);
    expect(login.getFreshProxyToken).not.toHaveBeenCalled();
  });

  it('does not send the next login to the proxy of the previous one', async () => {
    accessToken = 'access-b';
    const img = image(PROXY);
    xhr(PROXY);
    await flush();
    expect(FakeXhr.sent[0].headers).toEqual({});
    expect(img.src).toBe(PROXY);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('drops the login of a request when another user logs in while the token is renewed', async () => {
    login.getFreshProxyToken.mockImplementation(async () => {
      accessToken = 'access-b';
      return 'proxy-b';
    });
    xhr(PROXY);
    await flush();
    expect(FakeXhr.sent[0].headers).toEqual({});
  });

  it('asks as a visitor, as before, once the session has expired', async () => {
    login.getFreshProxyToken.mockRejectedValue(new SessionExpiredError());
    xhr(PROXY);
    const img = image(PROXY);
    await flush();
    expect(FakeXhr.sent[0].headers).toEqual({});
    expect(img.src).toBe(PROXY);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fails the picture when the proxy refuses it', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403 });
    const img = image(PROXY);
    await flush();
    expect(img.src).toBe('data:,');
  });

  it('keeps the last address given to an image', async () => {
    const img = image(PROXY);
    img.src = 'assets/icon.png';
    await flush();
    expect(img.getAttribute('src')).toBe('assets/icon.png');
  });

  it('decodes a picture after it has arrived', async () => {
    const native = HTMLImageElement.prototype as any;
    const img = image(PROXY);
    let decoded = false;
    const done = native.decode.call(img).then(() => { decoded = img.src === 'blob:tile'; });
    await flush();
    await done;
    expect(decoded).toBe(true);
  });

  it('wraps the browser once however many maps are opened', async () => {
    const wrapped = window.XMLHttpRequest;
    await service.start();
    expect(window.XMLHttpRequest).toBe(wrapped);
    expect(window.XMLHttpRequest.DONE).toBe(4);
  });
});
