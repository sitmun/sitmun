import { existsSync, readdirSync, readFileSync } from 'fs';
import { resolve } from 'path';

// The backend writes these files into TUI_SCHEMA, so the admin and the backend cannot drift apart.
const backend = resolve(__dirname, '../../../../sitmun-backend/src');
const releases = resolve(backend, 'main/resources/db/changelog/releases');

const byVersion = (a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  return x.map((n, i) => n - y[i]).find((d) => d !== 0) ?? 0;
};

/** A control's schema after every upgrade: its file in the newest release folder that has one. */
export function shippedSchema<T = unknown>(control: string): T {
  const file = readdirSync(releases)
    .filter((name) => /^\d+(\.\d+)*$/.test(name))
    .sort(byVersion)
    .reverse()
    .map((version) => resolve(releases, version, 'task-ui', `${control}.schema.json`))
    .find(existsSync);
  if (!file) throw new Error(`no schema file for ${control}`);
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}

/** A file of the backend's schema cases, `sitmun-backend/src/test/resources/task-ui/<control>.cases.json`. */
export function schemaCases<T = unknown>(control: string): T {
  return JSON.parse(readFileSync(resolve(backend, `test/resources/task-ui/${control}.cases.json`), 'utf8')) as T;
}
