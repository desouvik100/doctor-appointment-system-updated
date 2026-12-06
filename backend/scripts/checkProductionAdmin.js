require('dotenv').config();

async function checkProductionAdmin() {
  const { ADMIN_EMAIL, ADMIN_PASSWORD, BACKEND_URL } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD || !BACKEND_URL) {
    throw new Error('Set ADMIN_EMAIL, ADMIN_PASSWORD and BACKEND_URL');
  }
  const endpoint = new URL('/api/auth/admin/login', BACKEND_URL);
  if (endpoint.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(endpoint.hostname)) {
    throw new Error('Use HTTPS for a remote admin login check');
  }
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    redirect: 'error',
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error(`Admin login returned HTTP ${response.status}`);
  const { token } = await response.json();
  const logout = await fetch(new URL('/api/auth/logout', endpoint), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    redirect: 'error',
    signal: AbortSignal.timeout(10000)
  });
  if (!logout.ok) throw new Error(`Admin logout returned HTTP ${logout.status}`);
  console.log('Admin login and logout succeeded');
}

checkProductionAdmin().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
