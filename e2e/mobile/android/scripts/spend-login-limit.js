// Spends the per-username login limit (default 10 failures) of output.limitUser through the mobile
// login. Run it just before the app's own login: the limit gives one failure back every 90 s.
for (let i = 0; i < 10; i++) {
  const failed = http.post(`${GATEWAY_BACKEND_URL}/api/authenticate/mobile`, {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: output.limitUser, password: 'wrong-password' }),
  });
  if (failed.status !== 401) throw new Error(`failure ${i + 1}: ${failed.status} ${failed.body}`);
}
