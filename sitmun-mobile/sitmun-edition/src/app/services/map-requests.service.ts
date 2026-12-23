import { Injectable } from '@angular/core';

import { InstancesService } from './instances.service';
import { LoginService } from './login.service';
import { matchesTrustedBase } from './trusted-origin.util';

const FAILED_IMAGE = 'data:,';

/**
 * Sends the user's login with the requests the map makes to the proxy of the signed-in instance.
 *
 * API-CNIG has no option for request headers. It loads capabilities, features and feature info with
 * XMLHttpRequest, and tiles, pictures and legends with <img>, so both are wrapped here. A request to
 * any other address goes through unchanged.
 */
@Injectable({
  providedIn: 'root'
})
export class MapRequestsService {

  private proxyBase = '';
  private session = '';
  private installed = false;
  private loading = new WeakMap<HTMLImageElement, Promise<void>>();

  constructor(
    private loginService: LoginService,
    private instancesService: InstancesService
  ) { }

  /** Takes the current login and its instance as the ones the map's requests belong to. */
  async start() {
    this.proxyBase = await this.instancesService.getMiddlewareBaseUrl();
    this.session = this.loginService.getAccessToken();
    if (!this.installed) {
      this.installed = true;
      this.wrapXhr();
      this.wrapImages();
    }
  }

  /** The login goes only to the proxy it was started with, and only while that login lasts. */
  private isTrusted(url: string): boolean {
    return !!this.session
      && this.session === this.loginService.getAccessToken()
      && matchesTrustedBase(url, this.proxyBase);
  }

  private async authHeaders(url: string): Promise<Record<string, string>> {
    try {
      const token = await this.loginService.getFreshProxyToken();
      return this.isTrusted(url) ? { Authorization: `Bearer ${token}` } : {};
    } catch {
      // Expired session or no connection: the request goes out without a login.
      return {};
    }
  }

  private wrapXhr() {
    window.XMLHttpRequest = new Proxy(window.XMLHttpRequest, {
      construct: (Xhr) => this.withLogin(new Xhr())
    });
  }

  // Own properties, because Capacitor's constructor returns an object of its own.
  private withLogin(xhr: XMLHttpRequest): XMLHttpRequest {
    const { open, send } = xhr;
    let url = '';
    let async = true;
    xhr.open = (method: string, target: string | URL, isAsync: boolean = true, user?: string | null, password?: string | null) => {
      url = String(target);
      async = isAsync;
      open.call(xhr, method, target, isAsync, user, password);
    };
    xhr.send = (body?: Document | XMLHttpRequestBodyInit | null) => {
      if (!async || !this.isTrusted(url)) {
        send.call(xhr, body);
        return;
      }
      void this.authHeaders(url).then(headers => {
        Object.entries(headers).forEach(([name, value]) => xhr.setRequestHeader(name, value));
        send.call(xhr, body);
      });
    };
    return xhr;
  }

  private wrapImages() {
    const image = HTMLImageElement.prototype;
    const src = Object.getOwnPropertyDescriptor(image, 'src') as PropertyDescriptor;
    const decode = image.decode;
    const { loading } = this;
    const load = (img: HTMLImageElement, url: string) => {
      const pending: Promise<void> = this.fetchImage(url).then(address => {
        if (loading.get(img) !== pending) {
          return;
        }
        loading.delete(img);
        if (address.startsWith('blob:')) {
          const release = () => URL.revokeObjectURL(address);
          img.addEventListener('load', release, { once: true });
          img.addEventListener('error', release, { once: true });
        }
        src.set?.call(img, address);
      });
      loading.set(img, pending);
    };
    const isTrusted = this.isTrusted.bind(this);
    Object.defineProperty(image, 'src', {
      ...src,
      set(this: HTMLImageElement, value: string) {
        loading.delete(this);
        if (isTrusted(String(value))) {
          load(this, String(value));
        } else {
          src.set?.call(this, value);
        }
      }
    });
    image.decode = async function (this: HTMLImageElement) {
      await loading.get(this);
      return decode.call(this);
    };
  }

  /** Returns the address to show: the picture itself, or one that fails if the proxy refused it. */
  private async fetchImage(url: string): Promise<string> {
    const headers = await this.authHeaders(url);
    if (!headers['Authorization']) {
      return url;
    }
    try {
      const response = await fetch(url, { headers });
      return response.ok ? URL.createObjectURL(await response.blob()) : FAILED_IMAGE;
    } catch {
      return FAILED_IMAGE;
    }
  }
}
