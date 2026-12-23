import { Injectable } from '@angular/core';

import { CapacitorHttp } from '@capacitor/core';

import { environment } from '@environments/environment';

import { DatabaseService } from './database.service';
import { InstancesService } from './instances.service';
import { createOfflinePassword, matchesOfflinePassword } from './offline-password';

export class SessionExpiredError extends Error {
  constructor() {
    super('Session expired');
    this.name = 'SessionExpiredError';
  }
}

/** The backend's login attempt limit refused the login (HTTP 429); the password was not checked. */
export class TooManyLoginAttemptsError extends Error {
  constructor() {
    super('Too many failed login attempts');
    this.name = 'TooManyLoginAttemptsError';
  }
}

const PROXY_TOKEN_MARGIN = 5000;

/** Milliseconds from issue to expiry. The phone's clock may differ from the server's, so neither date is compared with it. */
function tokenLifetime(token: string): number {
  try {
    const { iat, exp } = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return (exp - iat) * 1000 || 0;
  } catch {
    return 0;
  }
}

@Injectable({
  providedIn: 'root'
})
export class LoginService {

  private accessToken = '';
  private proxyToken = '';
  private proxyTokenRenewAt = 0;
  private proxyRenewal: Promise<string> | null = null;

  constructor(
    private dbService: DatabaseService,
    private instancesServices: InstancesService
  ) { }

  getToken() {
    return this.accessToken;
  }

  getAccessToken() {
    return this.accessToken;
  }

  getProxyToken() {
    return this.proxyToken;
  }

  /** True when there is an access token and its `exp` is at least 30 s away. */
  hasValidAccessToken(): boolean {
    if (!this.accessToken) {
      return false;
    }
    try {
      const payload = JSON.parse(
        atob(this.accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))
      );
      return typeof payload.exp === 'number' && payload.exp * 1000 > Date.now() + 30000;
    } catch {
      return false;
    }
  }

  logout() {
    if (this.accessToken || this.proxyToken) {
      this.dbService.logoutUser();
    }
    this.accessToken = '';
    this.proxyToken = '';
    this.proxyRenewal = null;
  }

  async login(user: string, password: string) {
    const base = await this.instancesServices.getInstanceUrl();
    const url = base.concat(environment.authenticationPath);
    const options = {
      url,
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      data: {
        username: user,
        password
      },
      params: {}
    };
    const token = await this.request(options, this.authenticateSuccess.bind(this));
    await this.ensureProxyToken();
    await this.dbService.saveOfflinePassword(user, await createOfflinePassword(password));
    return token;
  }

  /** Checks the password against the one of the user's last online login on this phone. */
  async checkOfflinePassword(user: string, password: string): Promise<boolean> {
    const saved = await this.dbService.getOfflinePassword(user);
    return saved !== null && matchesOfflinePassword(password, saved);
  }

  async ensureProxyToken() {
    if (!this.hasValidAccessToken()) {
      throw new SessionExpiredError();
    }
    if (this.proxyToken) {
      return this.proxyToken;
    }
    return this.requestProxyToken();
  }

  /** Returns a proxy token that is not about to expire. Calls made at the same time share one renewal. */
  async getFreshProxyToken(): Promise<string> {
    if (this.proxyToken && Date.now() < this.proxyTokenRenewAt) {
      return this.proxyToken;
    }
    if (!this.hasValidAccessToken()) {
      throw new SessionExpiredError();
    }
    if (!this.proxyRenewal) {
      const renewal = this.requestProxyToken().finally(() => {
        if (this.proxyRenewal === renewal) {
          this.proxyRenewal = null;
        }
      });
      this.proxyRenewal = renewal;
    }
    return this.proxyRenewal;
  }

  private async requestProxyToken(): Promise<string> {
    const session = this.accessToken;
    const base = await this.instancesServices.getInstanceUrl();
    const url = base.concat('/api/authenticate/proxy');
    const options = {
      url,
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${session}`
      },
      params: {},
      data: {}
    };
    return this.request(options, (resp: any) => {
      if (this.accessToken !== session) {
        throw new SessionExpiredError();
      }
      if (resp.status !== 200 || !resp.data?.proxy_token) {
        this.proxyToken = '';
        throw new SessionExpiredError();
      }
      this.proxyToken = resp.data.proxy_token;
      this.proxyTokenRenewAt = Date.now() + tokenLifetime(this.proxyToken) - PROXY_TOKEN_MARGIN;
      return this.proxyToken;
    });
  }

  async reissueProxyToken() {
    this.proxyToken = '';
    console.log('Refrescando proxyToken');
    return this.ensureProxyToken();
  }

  /**
   * Ensures a proxy token, runs send once, and on HTTP 401 reissues the proxy
   * token and retries send exactly once.
   */
  async withProxyRetry<T extends { status: number }>(send: () => Promise<T>): Promise<T> {
    await this.ensureProxyToken();
    let resp = await send();
    if (resp.status === 401) {
      await this.reissueProxyToken();
      resp = await send();
    }
    return resp;
  }

  private authenticateSuccess(resp: any) {
    if (resp.status === 429) {
      throw new TooManyLoginAttemptsError();
    }
    this.accessToken = resp.data.access_token;
    this.proxyToken = '';
    this.proxyRenewal = null;
    return this.accessToken;
  }

  private request(options: any, callback: (...args: any[]) => any) {
    return new Promise<any>((resolve, reject) => {
      CapacitorHttp.request(options).then(data => {
        resolve(callback(data));
      }).catch(error => {
        reject(error);
      });
    });
  }
}
