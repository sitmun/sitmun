// Spends the per-username login limit (default 10 failures) of a new username through the mobile
// login, and returns it in output.limitUser for the flow to type.
const username = `limit${Date.now()}`;
for (let i = 0; i < 10; i++) {
  const failed = http.post(`${GATEWAY_BACKEND_URL}/api/authenticate/mobile`, {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: 'wrong-password' }),
  });
  if (failed.status !== 401) throw new Error(`failure ${i + 1}: ${failed.status} ${failed.body}`);
}
output.limitUser = username;
