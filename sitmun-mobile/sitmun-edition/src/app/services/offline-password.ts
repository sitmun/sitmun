const ITERATIONS = 600_000;

/** What the phone keeps to check a password offline. All text is hex; the password itself is never stored. */
export interface OfflinePassword {
  salt: string;
  iterations: number;
  hash: string;
}

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

const fromHex = (hex: string) =>
  Uint8Array.from(hex.match(/../g) ?? [], (byte) => parseInt(byte, 16));

async function hash(password: string, salt: string, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(salt), iterations },
    key,
    256,
  );
  return toHex(new Uint8Array(bits));
}

export async function createOfflinePassword(password: string): Promise<OfflinePassword> {
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  return { salt, iterations: ITERATIONS, hash: await hash(password, salt, ITERATIONS) };
}

export async function matchesOfflinePassword(password: string, saved: OfflinePassword): Promise<boolean> {
  return (await hash(password, saved.salt, saved.iterations)) === saved.hash;
}
