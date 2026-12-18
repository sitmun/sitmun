// Blocks (BLOCKED=true) or unblocks (BLOCKED=false) the edition user through the admin API.
const login = http.post(`${GATEWAY_BACKEND_URL}/api/authenticate/admin`, {
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'admin', password: 'admin' }),
});
const cookie = /admin_access_token=[^;,]+/.exec(login.headers['set-cookie'] ?? '');
if (!login.ok || !cookie) throw new Error(`admin login: ${login.status} ${login.body}`);
const headers = { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json', Cookie: cookie[0] };
const user = json(http.get(EDITION_USER_URL, { headers }).body);
delete user._links;
user.blocked = BLOCKED === 'true';
// PUT, not PATCH: a PATCH without a password re-encodes the stored hash and the login then fails.
const put = http.put(EDITION_USER_URL, { headers, body: JSON.stringify(user) });
if (!put.ok) throw new Error(`blocked=${BLOCKED}: ${put.status} ${put.body}`);
