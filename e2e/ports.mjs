/**
 * Every port the root E2E harness binds, shifted by SITMUN_E2E_PORT_OFFSET.
 * Imported by the Playwright configs and specs, the e2e/scripts processes, and
 * the admin/viewer E2E proxy configs, so two checkouts can run suites at once.
 */
const BASE = {
  admin: 4300,
  viewer: 4400,
  backend: 18080,
  gateway: 18081,
  proxy: 18082,
  mbtiles: 18084,
  wmsStub: 18093,
  wmtsStub: 18094,
};

// Base ports differ by less than 1000 or by about 13,700, so a multiple of 1000
// up to 30000 never lands on another checkout's port and stays below the
// macOS ephemeral range (49152).
const MAX_OFFSET = 30_000;

function readOffset(raw) {
  if (raw === undefined || raw === '') {
    return 0;
  }
  const offset = Number(raw);
  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_OFFSET || offset % 1000 !== 0) {
    throw new Error(
      `SITMUN_E2E_PORT_OFFSET must be a multiple of 1000 from 0 to ${MAX_OFFSET}, got "${raw}"`,
    );
  }
  return offset;
}

export const portOffset = readOffset(process.env.SITMUN_E2E_PORT_OFFSET);

export const ports = Object.freeze(
  Object.fromEntries(Object.entries(BASE).map(([name, port]) => [name, port + portOffset])),
);

// Stubs and the gateway bind 127.0.0.1 only; the rest bind every interface.
export const urls = Object.freeze({
  admin: `http://localhost:${ports.admin}`,
  viewer: `http://localhost:${ports.viewer}`,
  backend: `http://localhost:${ports.backend}`,
  proxy: `http://localhost:${ports.proxy}`,
  gateway: `http://127.0.0.1:${ports.gateway}`,
  mbtiles: `http://127.0.0.1:${ports.mbtiles}`,
  wmsStub: `http://127.0.0.1:${ports.wmsStub}`,
  wmtsStub: `http://127.0.0.1:${ports.wmtsStub}`,
});
