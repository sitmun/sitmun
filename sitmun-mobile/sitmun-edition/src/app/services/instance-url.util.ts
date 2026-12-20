// The login sends the password to the instance, so plain http is kept to the
// hosts that development and the E2E suites use (10.0.2.2 is the emulator's host).
const CLEARTEXT_HOSTS = new Set(['localhost', '127.0.0.1', '10.0.2.2']);

/** Returns the i18n key that says why `url` cannot be the instance address, or null when it can. */
export function instanceUrlError(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return 'home.instanceInvalid';
  }
  if (parsed.protocol === 'https:') {
    return null;
  }
  if (parsed.protocol === 'http:') {
    return CLEARTEXT_HOSTS.has(parsed.hostname) ? null : 'home.instanceInsecure';
  }
  return 'home.instanceInvalid';
}

/** Returns the host (with port) of `url`, or an empty string when it is not an address. */
export function instanceHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}
