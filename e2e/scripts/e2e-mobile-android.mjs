#!/usr/bin/env node
/**
 * Android emulator + Maestro orchestration for edition/touristic mobile apps.
 * Builds APKs from temporary copies of the pinned module sources (does not
 * commit generated Android projects). Requires adb, ANDROID_HOME, and Maestro.
 */
import { createHash } from 'node:crypto';
import { spawn, execSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ports, urls } from '../ports.mjs';
import { assertBackupDisabled } from './android-backup-check.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const stackRoot = resolve(__dirname, '../..');
const artifactDir = join(stackRoot, 'test-results', 'mobile-android');
const editionSrc = join(stackRoot, 'sitmun-mobile', 'sitmun-edition');
const touristicSrc = join(stackRoot, 'sitmun-mobile', 'sitmun-touristic');

const EDITION_APP_ID = 10001;
const EDITION_TERRITORY_ID = 10001;
const EDITION_ROLE_ID = 10001;
const TOURISTIC_APP_ID = 10006;
const WMTS_SERVICE_ID = 10001;
const WMTS_LAYER_ID = 10001;
const WMTS_MATRIX_SET_PARAMETER_ID = 10002;
const WMTS_UPSTREAM_URL = `${urls.wmtsStub}/wmts`;
// The WMS stub's /wfs-edit feature type, saved with its prefix.
const EDITABLE_TYPE_NAME = 'app:e2e_edit_point';
const EDITABLE_FOLDER = 'E2E Edition';
const EDITABLE_LAYER = 'E2E Puntos';
const PROXY_KEY = 'test-only-insecure-middleware-secret';
const GATEWAY = urls.gateway;
// Short mobile token lifetimes for this suite only (#196). The edition-upload-*-token flows wait
// past them; the app treats an access token as expired 30 s before its exp. Every other flow must
// reach its upload within ACCESS_TOKEN_MS - 30 s of its login.
const PROXY_TOKEN_MS = 30_000;
const ACCESS_TOKEN_MS = 300_000;
const MIDDLEWARE = `${GATEWAY}/middleware`;
// The longest flow (edition-upload-access-token-expired) takes about 10 min on CI. A slow
// emulator once stretched single taps to 30 min, so a stuck flow must fail on its own.
const FLOW_TIMEOUT_MS = 15 * 60_000;

function failEarly(message) {
  console.error(`[e2e-mobile-android] ${message}`);
  process.exit(1);
}

function requireCmd(cmd, hint) {
  try {
    execSync(`command -v ${cmd}`, { stdio: 'ignore' });
  } catch {
    failEarly(`Required command missing: ${cmd}. ${hint ?? ''}`);
  }
}

function sha256(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function gitSha(repoPath) {
  return execSync('git rev-parse HEAD', { cwd: repoPath, encoding: 'utf8' }).trim();
}

function run(cmd, args, options = {}) {
  console.error(`[e2e-mobile-android] $ ${cmd} ${args.join(' ')}`);
  const result = spawnSync(cmd, args, {
    stdio: 'inherit',
    encoding: 'utf8',
    ...options,
  });
  if (result.error?.code === 'ETIMEDOUT') {
    throw Object.assign(new Error(`${cmd} timed out after ${options.timeout} ms`), { timedOut: true });
  }
  if (result.status !== 0) {
    throw new Error(`${cmd} exited with code ${result.status}`);
  }
}

/** Saves what the emulator shows and how loaded it is, for a flow that timed out. */
function snapshotDevice(outDir) {
  const capture = (file, args) => {
    const result = spawnSync('adb', args, { timeout: 30_000, maxBuffer: 64 << 20 });
    if (result.stdout?.length) writeFileSync(join(outDir, file), result.stdout);
    else writeFileSync(join(outDir, `${file}.err`), `${result.error ?? `exit ${result.status}`}\n${result.stderr ?? ''}`);
  };
  capture('timeout-screen.png', ['exec-out', 'screencap', '-p']);
  capture('timeout-hierarchy.xml', ['exec-out', 'uiautomator', 'dump', '/dev/tty']);
  capture('timeout-window.txt', ['shell', 'dumpsys', 'window', 'windows']);
  capture('timeout-top.txt', ['shell', 'top', '-b', '-n', '1', '-m', '25']);
  capture('timeout-meminfo.txt', ['shell', 'cat', '/proc/meminfo', '/proc/loadavg']);
}

async function waitFor(url, timeoutMs = 180_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function jsonFetch(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { res, body, text };
}

function estimateBody(fixture, overrides = {}) {
  return {
    services: [{ serviceId: fixture.serviceId, layerIds: [fixture.layerId] }],
    bbox: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
    minZoom: 0,
    maxZoom: 1,
    srs: 'EPSG:3857',
    ...overrides,
  };
}

function requireOk(label, res, text) {
  if (!res.ok) {
    throw new Error(`${label} failed: ${res.status} ${text}`);
  }
}

function requireStatus(label, res, predicate, text) {
  if (!predicate(res.status)) {
    throw new Error(`${label}: unexpected status ${res.status} ${text}`);
  }
}

/** Mirror e2e/mobile/setup so Android flows see ED + public touristic apps. */
async function provisionMobileBackend(gatewayBackend) {
  const login = await jsonFetch(`${gatewayBackend}/api/authenticate/admin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin' }),
  });
  requireOk('admin login', login.res, login.text);
  const cookieHeader =
    typeof login.res.headers.getSetCookie === 'function'
      ? login.res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
      : (login.res.headers.get('set-cookie') ?? '')
          .split(',')
          .map((c) => c.split(';')[0].trim())
          .join('; ');
  if (!cookieHeader) {
    throw new Error('admin login returned no Set-Cookie header');
  }
  const patchHeaders = {
    'X-SITMUN-Client': 'admin',
    'Content-Type': 'application/merge-patch+json',
    Cookie: cookieHeader,
  };
  const jsonHeaders = {
    'X-SITMUN-Client': 'admin',
    'Content-Type': 'application/json',
    Cookie: cookieHeader,
  };
  const uriHeaders = {
    'X-SITMUN-Client': 'admin',
    'Content-Type': 'text/uri-list',
    Cookie: cookieHeader,
  };

  const patchEdition = await jsonFetch(`${gatewayBackend}/api/applications/${EDITION_APP_ID}`, {
    method: 'PATCH',
    headers: patchHeaders,
    body: JSON.stringify({ type: 'ED', appPrivate: false }),
  });
  requireOk('patch ED app', patchEdition.res, patchEdition.text);

  const serviceResponse = await jsonFetch(
    `${gatewayBackend}/api/services/${WMTS_SERVICE_ID}`,
    { headers: { 'X-SITMUN-Client': 'admin', Cookie: cookieHeader } },
  );
  requireOk('get WMTS service', serviceResponse.res, serviceResponse.text);
  const service = serviceResponse.body;
  const updateService = await jsonFetch(`${gatewayBackend}/api/services/${WMTS_SERVICE_ID}`, {
    method: 'PUT',
    headers: jsonHeaders,
    body: JSON.stringify({
      name: service.name,
      type: service.type,
      blocked: service.blocked,
      serviceURL: WMTS_UPSTREAM_URL,
      isProxied: true,
      authenticationMode: null,
    }),
  });
  requireOk('update WMTS service', updateService.res, updateService.text);

  // The fixture names a grid the stub does not publish, and the map would ask for no tile.
  const updateMatrixSet = await jsonFetch(
    `${gatewayBackend}/api/service-parameters/${WMTS_MATRIX_SET_PARAMETER_ID}`,
    { method: 'PATCH', headers: patchHeaders, body: JSON.stringify({ value: 'styled-25831' }) },
  );
  requireOk('update WMTS matrix set', updateMatrixSet.res, updateMatrixSet.text);

  // Keep credentials short: ion-input + Maestro can truncate long values.
  const username = `ea${Date.now().toString(36)}`;
  const password = `E2e!${Date.now().toString(36).slice(-6)}A1`;
  const createUser = await jsonFetch(`${gatewayBackend}/api/users`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      username,
      password,
      administrator: false,
      blocked: false,
      firstName: 'E2E',
      lastName: 'Android',
      email: 'e2e-android@example.com',
    }),
  });
  if (createUser.res.status !== 201) {
    throw new Error(`create edition user failed: ${createUser.res.status} ${createUser.text}`);
  }
  let userId = createUser.body?.id;
  if (!userId) {
    const location = createUser.res.headers.get('location');
    const match = location?.match(/\/users\/(\d+)/);
    userId = match ? Number(match[1]) : undefined;
  }
  if (!userId) {
    throw new Error('create edition user returned no id');
  }
  const userSelf =
    createUser.body?._links?.self?.href ??
    createUser.res.headers.get('location') ??
    `${gatewayBackend}/api/users/${userId}`;
  const apiOrigin = new URL(userSelf).origin;

  const createConfig = await jsonFetch(`${gatewayBackend}/api/user-configurations`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      user: `${apiOrigin}/api/users/${userId}`,
      territory: `${apiOrigin}/api/territories/${EDITION_TERRITORY_ID}`,
      role: `${apiOrigin}/api/roles/${EDITION_ROLE_ID}`,
      appliesToChildrenTerritories: false,
    }),
  });
  if (createConfig.res.status !== 201) {
    throw new Error(
      `create user-configuration failed: ${createConfig.res.status} ${createConfig.text}`,
    );
  }

  const patchTouristic = await jsonFetch(
    `${gatewayBackend}/api/applications/${TOURISTIC_APP_ID}`,
    {
      method: 'PATCH',
      headers: patchHeaders,
      body: JSON.stringify({ appPrivate: false }),
    },
  );
  requireOk('patch touristic app', patchTouristic.res, patchTouristic.text);

  const assignRole = await jsonFetch(
    `${gatewayBackend}/api/applications/${TOURISTIC_APP_ID}/availableRoles`,
    {
      method: 'PUT',
      headers: uriHeaders,
      // Spring Data REST parses the last URI path segment as an id; avoid a trailing newline.
      body: `${gatewayBackend}/api/roles/${EDITION_ROLE_ID}`,
    },
  );
  requireOk('assign touristic role', assignRole.res, assignRole.text);

  // Fixture touristic app 10006 has no trees; touristic home navigation requires a type=touristic tree
  // with a menu root node or redirect throws on undefined rootNode.type.
  await provisionTouristicTree(gatewayBackend, cookieHeader);
  const editionTask = await provisionEditableLayer(gatewayBackend, cookieHeader);

  return {
    username,
    password,
    userId,
    appId: EDITION_APP_ID,
    territoryId: EDITION_TERRITORY_ID,
    serviceId: WMTS_SERVICE_ID,
    layerId: WMTS_LAYER_ID,
    editionTask,
  };
}

/**
 * Phase 8 flows 4–6: proxy/MBTiles success and denial against the same gateway
 * the rebuilt APKs use (API boundary; Maestro covers UI login/touristic).
 */
async function assertAndroidStackContracts(gatewayBackend, fixture) {
  console.error('[e2e-mobile-android] Asserting proxy/MBTiles stack contracts...');
  const gatewayMbtiles = await jsonFetch(`${GATEWAY}/mbtiles/estimate`);
  requireStatus('direct gateway /mbtiles', gatewayMbtiles.res, (s) => s === 404, gatewayMbtiles.text);

  const mobile = await jsonFetch(`${gatewayBackend}/api/authenticate/mobile`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: fixture.username, password: fixture.password }),
  });
  requireOk('mobile login', mobile.res, mobile.text);
  if (mobile.res.headers.get('set-cookie')) {
    throw new Error('mobile login must not set cookies');
  }
  const accessToken = mobile.body?.access_token;
  if (!accessToken) {
    throw new Error('mobile login missing access_token');
  }

  const proxyExchange = await jsonFetch(`${gatewayBackend}/api/authenticate/proxy`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  requireOk('proxy token exchange', proxyExchange.res, proxyExchange.text);
  const proxyToken = proxyExchange.body?.proxy_token;
  if (!proxyToken || proxyToken === accessToken) {
    throw new Error('proxy exchange did not return a distinct proxy_token');
  }

  const body = estimateBody(fixture);
  const missing = await jsonFetch(
    `${MIDDLEWARE}/proxy/${fixture.appId}/${fixture.territoryId}/mbtiles/estimate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
  requireStatus('missing bearer', missing.res, (s) => s >= 400, missing.text);

  const wrongUse = await jsonFetch(
    `${MIDDLEWARE}/proxy/${fixture.appId}/${fixture.territoryId}/mbtiles/estimate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
  );
  requireStatus('access_token as proxy', wrongUse.res, (s) => s >= 400, wrongUse.text);

  const wrongTer = await jsonFetch(
    `${MIDDLEWARE}/proxy/${fixture.appId}/999999/mbtiles/estimate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${proxyToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
  );
  requireStatus('wrong territory', wrongTer.res, (s) => s >= 400, wrongTer.text);

  const estimate = await jsonFetch(
    `${MIDDLEWARE}/proxy/${fixture.appId}/${fixture.territoryId}/mbtiles/estimate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${proxyToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
  );
  requireOk('mbtiles estimate', estimate.res, estimate.text);

  const create = await jsonFetch(
    `${MIDDLEWARE}/proxy/${fixture.appId}/${fixture.territoryId}/mbtiles`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${proxyToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
  );
  requireOk('mbtiles create', create.res, create.text);
  const jobHandle = create.body?.jobHandle;
  if (!jobHandle || /^\d+$/.test(String(jobHandle))) {
    throw new Error(`mbtiles create returned non-opaque jobHandle: ${jobHandle}`);
  }

  const status = await jsonFetch(
    `${MIDDLEWARE}/proxy/${fixture.appId}/${fixture.territoryId}/mbtiles/${jobHandle}`,
    { headers: { Authorization: `Bearer ${proxyToken}` } },
  );
  requireStatus('mbtiles status', status.res, (s) => s < 500, status.text);

  // The job runs in the background: ask for the file until the job has written it.
  let file;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    file = await jsonFetch(
      `${MIDDLEWARE}/proxy/${fixture.appId}/${fixture.territoryId}/mbtiles/${jobHandle}/file`,
      { headers: { Authorization: `Bearer ${proxyToken}` } },
    );
    if (file.res.ok) break;
    await new Promise((done) => setTimeout(done, 1000));
  }
  requireOk('mbtiles file', file.res, file.text);
  if (!file.text.startsWith('SQLite format 3')) throw new Error('mbtiles file is not an MBTiles database');
  const fileDenied = await jsonFetch(
    `${MIDDLEWARE}/proxy/${fixture.appId}/${fixture.territoryId}/mbtiles/${jobHandle}/file`,
  );
  requireStatus('mbtiles file missing bearer', fileDenied.res, (s) => s >= 400, fileDenied.text);

  // Touch proxy-key backend canonicalization used by middleware (edition proxy path).
  const backendConfig = await jsonFetch(`${gatewayBackend}/api/config/proxy/mbtiles`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${proxyToken}`,
      'X-SITMUN-Proxy-Key': PROXY_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      appId: fixture.appId,
      territoryId: fixture.territoryId,
      action: 'estimate',
      ...body,
    }),
  });
  requireOk('backend mbtiles config', backendConfig.res, backendConfig.text);
  if (!backendConfig.body?.tileRequest?.mapServices?.[0]?.url) {
    throw new Error('backend mbtiles config missing canonical map service URL');
  }

  console.error('[e2e-mobile-android] Proxy/MBTiles stack contracts OK.');
}

async function provisionTouristicTree(gatewayBackend, cookieHeader) {
  const jsonHeaders = {
    'X-SITMUN-Client': 'admin',
    'Content-Type': 'application/json',
    Cookie: cookieHeader,
  };
  const uriHeaders = {
    'X-SITMUN-Client': 'admin',
    'Content-Type': 'text/uri-list',
    Cookie: cookieHeader,
  };

  const tree = await jsonFetch(`${gatewayBackend}/api/trees`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      name: 'E2E Touristic',
      type: 'touristic',
      description: 'android e2e',
    }),
  });
  if (!tree.res.ok) {
    throw new Error(`create touristic tree failed: ${tree.res.status} ${tree.text}`);
  }
  const treeUri = tree.body?._links?.self?.href;
  if (!treeUri) {
    throw new Error('create touristic tree returned no self link');
  }

  const node = await jsonFetch(`${gatewayBackend}/api/tree-nodes`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      name: 'E2E Home',
      type: 'menu',
      visible: true,
      order: 1,
      tree: treeUri,
    }),
  });
  if (!node.res.ok) {
    throw new Error(`create touristic root node failed: ${node.res.status} ${node.text}`);
  }

  // A list page under the home menu, so touristic-parent-header.yaml can check the parent header (#200).
  let parentUri = node.body?._links?.self?.href;
  for (const child of [
    { name: 'E2E Transport', type: 'list', description: 'E2E transport lines and timetables' },
    { name: 'E2E Bus', type: 'list', description: 'E2E bus child' },
  ]) {
    const created = await jsonFetch(`${gatewayBackend}/api/tree-nodes`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ ...child, visible: true, order: 1, tree: treeUri, parent: parentUri }),
    });
    if (!created.res.ok) {
      throw new Error(`create touristic node ${child.name} failed: ${created.res.status} ${created.text}`);
    }
    parentUri = created.body?._links?.self?.href;
  }

  const appTrees = await jsonFetch(`${gatewayBackend}/api/application-trees`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      application: `${gatewayBackend}/api/applications/${TOURISTIC_APP_ID}`,
      tree: treeUri,
    }),
  });
  if (!appTrees.res.ok) {
    throw new Error(`attach tree to app failed: ${appTrees.res.status} ${appTrees.text}`);
  }

  const roleTrees = await jsonFetch(`${gatewayBackend}/api/roles/${EDITION_ROLE_ID}/trees`, {
    method: 'GET',
    headers: { 'X-SITMUN-Client': 'admin', Cookie: cookieHeader },
  });
  if (!roleTrees.res.ok) {
    throw new Error(`list role trees failed: ${roleTrees.res.status} ${roleTrees.text}`);
  }
  const existing =
    roleTrees.body?._embedded?.trees?.map((t) => t._links?.self?.href).filter(Boolean) ?? [];
  const merged = existing.includes(treeUri) ? existing : [...existing, treeUri];
  const putRoleTrees = await jsonFetch(`${gatewayBackend}/api/roles/${EDITION_ROLE_ID}/trees`, {
    method: 'PUT',
    headers: uriHeaders,
    body: merged.join('\n'),
  });
  if (!putRoleTrees.res.ok) {
    throw new Error(
      `attach tree to role failed: ${putRoleTrees.res.status} ${putRoleTrees.text}`,
    );
  }
}

/**
 * Edition tree with one editable point layer: an edit task (type 0) on a WFS cartography served by
 * the WMS stub's /wfs-edit, which answers every GetFeature with one point at the map's opening centre.
 */
async function provisionEditableLayer(gatewayBackend, cookieHeader) {
  const api = `${gatewayBackend}/api`;
  const headers = { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json', Cookie: cookieHeader };
  const uriHeaders = { ...headers, 'Content-Type': 'text/uri-list' };
  const create = async (path, data) => {
    const response = await jsonFetch(`${api}/${path}`, { method: 'POST', headers, body: JSON.stringify(data) });
    requireOk(`create ${path}`, response.res, response.text);
    const href = response.body?._links?.self?.href ?? response.res.headers.get('location');
    if (!href) throw new Error(`create ${path} returned no self link`);
    return href;
  };
  const link = async (path, uris) => {
    const response = await jsonFetch(`${api}/${path}`, { method: 'PUT', headers: uriHeaders, body: uris.join('\n') });
    requireOk(`link ${path}`, response.res, response.text);
  };
  const idOf = (href) => href.split('/').pop();

  const service = await create('services', {
    name: 'e2e-android-wfs',
    type: 'WFS',
    serviceURL: `${urls.wmsStub}/wfs-edit`,
    isProxied: true,
    blocked: false,
    // The upload POSTs a WFS-T Transaction; the proxy refuses a body otherwise.
    acceptPost: 'AUTHENTICATED',
    allowTransaction: true,
  });
  // A Transaction body that binds the type's prefix needs the service to declare it.
  await create('service-parameters', {
    name: 'NAMESPACES',
    value: 'xmlns(app,http://e2e.sitmun/edit)',
    type: 'WFS',
    use: 'REQUEST',
    rule: 'FIXED',
    service,
  });
  const cartography = await create('cartographies', {
    name: 'E2E Puntos',
    layers: [EDITABLE_TYPE_NAME],
    queryableFeatureAvailable: false,
    queryableFeatureEnabled: false,
    useAllStyles: false,
    blocked: false,
    service,
  });
  await create('cartography-availabilities', { cartography, territory: `${api}/territories/${EDITION_TERRITORY_ID}` });
  const permission = await create('cartography-groups', { name: 'E2E Puntos permission', type: 'C' });
  await link(`cartography-groups/${idOf(permission)}/members`, [cartography]);
  await create('cartography-group-roles', { permission, role: `${api}/roles/${EDITION_ROLE_ID}`, access: 'readWrite' });

  const task = await create('tasks', {
    name: 'E2E Puntos edition',
    properties: {
      fields: [
        { name: 'code', label: 'Code', type: 'text', editable: true },
        { name: 'place', label: 'Place', type: 'text', editable: true },
        { name: 'population', label: 'Population', type: 'number', editable: true },
        { name: 'surveyed', label: 'Surveyed', type: 'date', editable: true },
        { name: 'photo', label: 'Photo', type: 'image', editable: true },
      ],
    },
  });
  await link(`tasks/${idOf(task)}/type`, [`${api}/task-types/0`]);
  await link(`tasks/${idOf(task)}/cartography`, [cartography]);
  await link(`tasks/${idOf(task)}/roles`, [`${api}/roles/${EDITION_ROLE_ID}`]);
  await create('task-availabilities', { task, territory: `${api}/territories/${EDITION_TERRITORY_ID}` });

  const tree = await create('trees', { name: 'E2E Edition', type: 'edition', description: 'android e2e' });
  const folder = await create('tree-nodes', { name: EDITABLE_FOLDER, type: 'folder', order: 1, tree });
  await create('tree-nodes', {
    name: EDITABLE_LAYER,
    type: 'cartography',
    order: 1,
    tree,
    parent: folder,
    task,
  });
  await create('application-trees', { application: `${api}/applications/${EDITION_APP_ID}`, tree });
  const roleTrees = await jsonFetch(`${api}/roles/${EDITION_ROLE_ID}/trees`, { headers });
  requireOk('list role trees', roleTrees.res, roleTrees.text);
  const existing = roleTrees.body?._embedded?.trees?.map((t) => t._links?.self?.href).filter(Boolean) ?? [];
  await link(`roles/${EDITION_ROLE_ID}/trees`, [...existing, tree]);
  // The profile names a task node's action `task/<id>`; the TOC edit button id carries it.
  return `task/${idOf(task)}`;
}

function patchTouristicEnvironment(touristicWork, backendUrl) {
  // ionic build --configuration=development replaces environment.ts with
  // environment.dev.ts, so both files must point at the local gateway.
  const envContents = `export const environment = {
  production: false,
  instancesUrl: '',
  instancesData: {
    e2e: {
      name: 'E2E Local',
      urlBackend: '${backendUrl}'
    }
  },
  cacheExpirationTime: 2
};
`;
  for (const name of ['environment.ts', 'environment.dev.ts']) {
    writeFileSync(join(touristicWork, 'src', 'environments', name), envContents);
  }
}

function copyAppSource(src, dest) {
  cpSync(src, dest, {
    recursive: true,
    filter: (source) => {
      const parts = source.split(sep);
      return !parts.includes('node_modules') && !parts.includes('.angular');
    },
  });
}

function copyMobileWorkspace(workRoot) {
  for (const name of ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.npmrc']) {
    cpSync(join(stackRoot, name), join(workRoot, name));
  }
  cpSync(join(stackRoot, 'patches'), join(workRoot, 'patches'), { recursive: true });
  for (const app of ['sitmun-admin', 'sitmun-viewer']) {
    const dest = join(workRoot, app);
    mkdirSync(dest, { recursive: true });
    cpSync(join(stackRoot, app, 'package.json'), join(dest, 'package.json'));
  }
  copyAppSource(editionSrc, join(workRoot, 'sitmun-mobile', 'sitmun-edition'));
  copyAppSource(touristicSrc, join(workRoot, 'sitmun-mobile', 'sitmun-touristic'));
}

/**
 * Returns the flow files to run, in shards.json order: every shard, one with
 * E2E_MOBILE_ANDROID_SHARD=1, or named flows with
 * E2E_MOBILE_ANDROID_FLOWS=edition-login-limit,edition-map-close-x.
 */
function selectFlows() {
  const flowDir = join(stackRoot, 'e2e', 'mobile', 'android');
  const shards = JSON.parse(readFileSync(join(flowDir, 'shards.json'), 'utf8'));
  const shard = process.env.E2E_MOBILE_ANDROID_SHARD;
  if (shard && !shards[shard - 1]) {
    throw new Error(`E2E_MOBILE_ANDROID_SHARD must be 1 to ${shards.length}, got "${shard}"`);
  }
  const names = shard ? shards[shard - 1] : shards.flat();
  const only = process.env.E2E_MOBILE_ANDROID_FLOWS?.split(',').map((name) => name.trim()).filter(Boolean);
  const selected = only ? names.filter((name) => only.includes(name)) : names;
  if (only && selected.length !== only.length) {
    throw new Error(`E2E_MOBILE_ANDROID_FLOWS names an unknown flow: ${only.join(', ')}`);
  }
  return selected.map((name) => join(flowDir, `${name}.yaml`));
}

async function main() {
  if (!existsSync(editionSrc) || !existsSync(touristicSrc)) {
    failEarly('Mobile apps missing under sitmun-mobile/');
  }

  requireCmd('adb', 'Install Android platform-tools and ensure an emulator/device is connected.');
  requireCmd('maestro', 'Install Maestro CLI: https://maestro.mobile.dev');
  if (!process.env.ANDROID_HOME && !process.env.ANDROID_SDK_ROOT) {
    failEarly('ANDROID_HOME or ANDROID_SDK_ROOT must be set.');
  }

  mkdirSync(artifactDir, { recursive: true });
  const workRoot = mkdtempSync(join(tmpdir(), 'sitmun-mobile-android-'));
  const children = [];
  let shuttingDown = false;

  function killProcessGroup(pid, signal) {
    try {
      process.kill(-pid, signal);
    } catch {
      try {
        process.kill(pid, signal);
      } catch {
        // already gone
      }
    }
  }

  function killChildren() {
    for (const child of children) {
      if (child.pid) killProcessGroup(child.pid, 'SIGTERM');
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500);
    for (const child of children) {
      if (child.pid) killProcessGroup(child.pid, 'SIGKILL');
    }
  }

  function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    killChildren();
    try {
      rmSync(workRoot, { recursive: true, force: true });
    } catch {
      // best effort
    }
  }

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      shutdown();
      process.exit(1);
    });
  }

  try {
    const selected = selectFlows();
    const devices = execSync('adb devices', { encoding: 'utf8' });
    const ready = devices
      .split('\n')
      .some((line) => line.includes('\tdevice') && !line.startsWith('List'));
    if (!ready) {
      throw new Error('No adb device/emulator in "device" state. Start an API 36 emulator first.');
    }

    // A slow emulator raises "Pixel Launcher isn't responding" over the app under test, and
    // Maestro then cannot see the app. With this setting Android kills the unresponsive app instead.
    run('adb', ['shell', 'settings', 'put', 'global', 'hide_error_dialogs', '1']);
    run('adb', ['reverse', `tcp:${ports.gateway}`, `tcp:${ports.gateway}`]);

    const webServers = [
      ['e2e:backend:mobile', `${urls.backend}/api/dashboard/health`],
      ['e2e:mbtiles', `${urls.mbtiles}/actuator/health`],
      ['e2e:proxy:mobile', `${urls.proxy}/actuator/health`],
      ['e2e:wmts-stub', `${urls.wmtsStub}/health`],
      ['e2e:wms-stub', `${urls.wmsStub}/health`],
      ['e2e:mobile:gateway', `${urls.gateway}/health`],
    ];

    const gradleOpts = [process.env.GRADLE_OPTS, '-Dorg.gradle.daemon=false']
      .filter(Boolean)
      .join(' ');
    for (const [script, url] of webServers) {
      const child = spawn('pnpm', ['run', script], {
        cwd: stackRoot,
        stdio: 'inherit',
        detached: true,
        env: {
          ...process.env,
          GRADLE_OPTS: gradleOpts,
          E2E_MOBILE_PROXY_TOKEN_MS: String(PROXY_TOKEN_MS),
          E2E_MOBILE_ACCESS_TOKEN_MS: String(ACCESS_TOKEN_MS),
        },
      });
      children.push(child);
      await waitFor(url);
    }

    const gatewayBackend = `${GATEWAY}/backend`;
    console.error('[e2e-mobile-android] Provisioning mobile backend fixtures...');
    const fixture = await provisionMobileBackend(gatewayBackend);
    await assertAndroidStackContracts(gatewayBackend, fixture);

    const editionWork = join(workRoot, 'sitmun-mobile', 'sitmun-edition');
    const touristicWork = join(workRoot, 'sitmun-mobile', 'sitmun-touristic');
    copyMobileWorkspace(workRoot);
    patchTouristicEnvironment(touristicWork, gatewayBackend);

    const sourceManifest = {
      editionSha: gitSha(editionSrc),
      touristicSha: gitSha(touristicSrc),
      builtAt: new Date().toISOString(),
    };

    run(
      'pnpm',
      [
        'ci',
        '--filter',
        './sitmun-mobile/sitmun-edition...',
        '--filter',
        './sitmun-mobile/sitmun-touristic...',
      ],
      { cwd: workRoot },
    );
    for (const appDir of [editionWork, touristicWork]) {
      run('pnpm', ['exec', 'ng', 'build', '--configuration=development'], { cwd: appDir });
      // Native projects are not committed in the mobile modules; generate in the temp copy.
      if (!existsSync(join(appDir, 'android'))) {
        run('pnpm', ['exec', 'cap', 'add', 'android'], { cwd: appDir });
      }
      // Edition's own manifest and resources replace the template, as its README says for a release build.
      if (appDir === editionWork) {
        cpSync(join(appDir, 'resources', 'android'), join(appDir, 'android', 'app', 'src', 'main'), {
          recursive: true,
        });
      }
      run('pnpm', ['exec', 'cap', 'sync', 'android'], { cwd: appDir });
      const gradle = join(appDir, 'android', process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
      if (!existsSync(gradle)) {
        throw new Error(`Capacitor android project missing gradlew at ${gradle}`);
      }
      // CI caches the Android modules apart from the root build's, keyed on the Capacitor versions.
      const androidGradleHome = process.env.E2E_ANDROID_GRADLE_USER_HOME;
      run(gradle, ['assembleDebug', '--no-daemon'], {
        cwd: join(appDir, 'android'),
        env: androidGradleHome ? { ...process.env, GRADLE_USER_HOME: androidGradleHome } : process.env,
      });
    }
    assertBackupDisabled(join(editionWork, 'android'));

    const editionApk = join(
      editionWork,
      'android',
      'app',
      'build',
      'outputs',
      'apk',
      'debug',
      'app-debug.apk',
    );
    const touristicApk = join(
      touristicWork,
      'android',
      'app',
      'build',
      'outputs',
      'apk',
      'debug',
      'app-debug.apk',
    );
    if (!existsSync(editionApk) || !existsSync(touristicApk)) {
      throw new Error('Debug APKs were not produced.');
    }

    sourceManifest.editionApkSha256 = sha256(editionApk);
    sourceManifest.touristicApkSha256 = sha256(touristicApk);
    writeFileSync(join(artifactDir, 'build-manifest.json'), JSON.stringify(sourceManifest, null, 2));

    run('adb', ['install', '-r', editionApk]);
    run('adb', ['install', '-r', touristicApk]);

    const maestroEnv = [
      '-e',
      `EDITION_USERNAME=${fixture.username}`,
      '-e',
      `EDITION_PASSWORD=${fixture.password}`,
      '-e',
      `GATEWAY_URL=${GATEWAY}`,
      '-e',
      `GATEWAY_BACKEND_URL=${gatewayBackend}`,
      '-e',
      `EDITION_TASK=${fixture.editionTask}`,
      '-e',
      `WFS_EDIT_TRANSACTIONS_URL=${urls.wmsStub}/wfs-edit/transactions`,
      '-e',
      `WMTS_TILES_URL=${urls.wmtsStub}/last-query`,
      '-e',
      `EDITION_USER_URL=${gatewayBackend}/api/users/${fixture.userId}`,
    ];
    for (const flow of selected) {
      run('adb', ['shell', 'am', 'force-stop', 'org.sitmun.mobile.editor']);
      run('adb', ['shell', 'am', 'force-stop', 'org.sitmun.mobile.touristic']);
      const maestroOut = join(artifactDir, 'maestro', basename(flow, '.yaml'));
      mkdirSync(maestroOut, { recursive: true });
      try {
        run(
          'maestro',
          [
            'test',
            '--debug-output',
            maestroOut,
            '--test-output-dir',
            maestroOut,
            '--flatten-debug-output',
            ...maestroEnv,
            flow,
          ],
          { timeout: FLOW_TIMEOUT_MS, killSignal: 'SIGKILL' },
        );
      } catch (error) {
        if (error.timedOut) snapshotDevice(maestroOut);
        throw error;
      }
    }

    console.error('[e2e-mobile-android] Maestro flows completed.');
  } catch (error) {
    console.error(`[e2e-mobile-android] ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  } finally {
    shutdown();
  }
}

main();
