import { webcrypto } from 'node:crypto';
import { TextEncoder } from 'node:util';

import { setupZoneTestEnv } from 'jest-preset-angular/setup-env/zone';

setupZoneTestEnv();

// jsdom has neither crypto.subtle nor TextEncoder.
Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
Object.assign(globalThis, { TextEncoder });
