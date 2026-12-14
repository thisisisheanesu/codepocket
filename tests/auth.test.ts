import { describe, expect, it } from 'vitest';
import { createTestEnv, req } from './helpers/d1-mock';

describe('Authentication & Session Cookies', () => {
  it('signs up a user, sets HttpOnly SameSite=Lax cookie, and creates a default email channel', async () => {
    const env = createTestEnv();
    const res = await req(env, '/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@indie.dev',
        password: 'Password123!',
        name: 'Alice',
      }),
    });

    expect(res.status).toBe(201);
    const setCookie = res.headers.get('set-cookie') || '';
    expect(setCookie).toContain('cp_session=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');

    const body = (await res.json()) as { user: { email: string; plan: string } };
    expect(body.user.email).toBe('alice@indie.dev');
    expect(body.user.plan).toBe('free');

    // Verify /api/auth/me and default email alert channel
    const cookie = setCookie.split(';')[0];
    const meRes = await req(env, '/api/auth/me', { headers: { Cookie: cookie } });
    expect(meRes.status).toBe(200);

    const chRes = await req(env, '/api/channels', { headers: { Cookie: cookie } });
    const chData = (await chRes.json()) as { channels: Array<{ type: string }> };
    expect(chData.channels).toHaveLength(1);
    expect(chData.channels[0].type).toBe('email');
  });

  it('rejects duplicate emails and weak passwords', async () => {
    const env = createTestEnv();
    const shortRes = await req(env, '/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'short@test.dev', password: '123' }),
    });
    expect(shortRes.status).toBe(400);

    await req(env, '/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'dup@test.dev', password: 'Password123!' }),
    });

    const dupRes = await req(env, '/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'DUP@test.dev', password: 'Password123!' }),
    });
    expect(dupRes.status).toBe(409);
  });

  it('authenticates on login, rejects wrong password, and invalidates session on logout', async () => {
    const env = createTestEnv();
    await req(env, '/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@test.dev', password: 'MyPassword99!' }),
    });

    const badLogin = await req(env, '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@test.dev', password: 'WrongPassword!' }),
    });
    expect(badLogin.status).toBe(401);

    const goodLogin = await req(env, '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@test.dev', password: 'MyPassword99!' }),
    });
    expect(goodLogin.status).toBe(200);
    const cookie = (goodLogin.headers.get('set-cookie') || '').split(';')[0];

    // Dashboard renders for authenticated user
    const dashRes = await req(env, '/app', { headers: { Cookie: cookie } });
    expect(dashRes.status).toBe(200);
    expect(await dashRes.text()).toContain('Your Monitors');

    // Logout destroys session
    await req(env, '/api/auth/logout', { method: 'POST', headers: { Cookie: cookie } });
    const afterLogout = await req(env, '/api/auth/me', { headers: { Cookie: cookie } });
    expect(afterLogout.status).toBe(401);

    // Unauthenticated /app redirects to /login
    const unauthDash = await req(env, '/app');
    expect(unauthDash.status).toBe(302);
    expect(unauthDash.headers.get('location')).toBe('/login');
  });

  it('blocks unauthenticated requests and tampered cookies on protected API routes', async () => {
    const env = createTestEnv();
    for (const path of ['/api/monitors', '/api/channels', '/api/incidents', '/api/status-pages', '/api/billing']) {
      const r = await req(env, path);
      expect(r.status, `Expected 401 on ${path}`).toBe(401);
    }

    const tampered = await req(env, '/api/auth/me', {
      headers: { Cookie: 'cp_session=fake_token.0000000000000000' },
    });
    expect(tampered.status).toBe(401);
  });
});
