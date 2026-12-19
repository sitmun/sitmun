// Blocks (BLOCKED=true) or unblocks (BLOCKED=false) the edition user through the admin API.
const login = http.post(`${GATEWAY_BACKEND_URL}/api/authenticate/admin`, {
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'admin', password: 'admin' }),
});
const cookie = /admin_access_token=[^;,]+/.exec(login.headers['set-cookie'] ?? '');
if (!login.ok || !cookie) throw new Error(`admin login: ${login.status} ${login.body}`);
const patch = http.request(EDITION_USER_URL, {
  method: 'PATCH',
  headers: { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/merge-patch+json', Cookie: cookie[0] },
  body: JSON.stringify({ blocked: BLOCKED === 'true' }),
});
if (!patch.ok) throw new Error(`blocked=${BLOCKED}: ${patch.status} ${patch.body}`);
