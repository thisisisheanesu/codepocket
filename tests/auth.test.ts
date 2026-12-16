import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestEnv, req } from './helpers/d1-mock';

afterEach(() => {
  vi.restoreAllMocks();
});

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

  it('supports Google OAuth sign-in, CSRF state verification, account creation, and email linking', async () => {
    const env = createTestEnv({
      GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'test-client-secret',
    });

    // Login page renders Continue with Google button when configured
    const loginHtml = await (await req(env, '/login')).text();
    expect(loginHtml).toContain('/api/auth/google');
    expect(loginHtml).toContain('Continue with Google');

    // Start OAuth -> sets state cookie and redirects to Google
    const startRes = await req(env, '/api/auth/google');
    expect(startRes.status).toBe(302);
    const loc = startRes.headers.get('location') || '';
    expect(loc).toContain('https://accounts.google.com/o/oauth2/v2/auth');
    expect(loc).toContain('client_id=test-client-id.apps.googleusercontent.com');
    const state = new URL(loc).searchParams.get('state')!;
    const stateCookie = (startRes.headers.get('set-cookie') || '').split(';')[0];
    expect(stateCookie).toContain('cp_oauth_state=');

    // Mismatched state rejected
    const badCb = await req(env, `/api/auth/google/callback?code=abc&state=wrong_state`, {
      headers: { Cookie: stateCookie },
    });
    expect(badCb.status).toBe(302);
    expect(badCb.headers.get('location')).toContain('/login?error=');

    // Valid callback creates user + session + default email channel
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: 'goog_tok_1' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            sub: 'google_sub_12345',
            email: 'founder@codepocket.dev',
            email_verified: true,
            name: 'Google Founder',
          }),
          { status: 200 }
        )
      );

    const okCb = await req(env, `/api/auth/google/callback?code=valid_code&state=${state}`, {
      headers: { Cookie: stateCookie },
    });
    expect(okCb.status).toBe(302);
    expect(okCb.headers.get('location')).toBe('/app');
    const setCookieRaw = okCb.headers.get('set-cookie') || '';
    const sessionMatch = setCookieRaw.match(/cp_session=[^;,\s]+/);
    const sessionCookie = sessionMatch ? sessionMatch[0] : '';
    expect(sessionCookie).toContain('cp_session=');

    const me = (await (await req(env, '/api/auth/me', { headers: { Cookie: sessionCookie } })).json()) as {
      user: { email: string; name: string };
    };
    expect(me.user.email).toBe('founder@codepocket.dev');
    expect(me.user.name).toBe('Google Founder');

    // Password login on Google-only account returns helpful message
    const pwRes = await req(env, '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'founder@codepocket.dev', password: 'SomePassword123!' }),
    });
    expect(pwRes.status).toBe(401);
    expect(((await pwRes.json()) as { error: string }).error).toContain('Continue with Google');

    // Dashboard renders concrete production URL in REST API curl snippet (never literal ${location.origin})
    const dashHtml = await (await req(env, '/app', { headers: { Cookie: sessionCookie } })).text();
    expect(dashHtml).toContain('https://codepocket.dev/api/incidents');
    expect(dashHtml).not.toContain('${location.origin}/api/incidents');

    // Returning Google user re-login after logout reuses the same account (no duplicate user/channel)
    await req(env, '/api/auth/logout', { method: 'POST', headers: { Cookie: sessionCookie } });
    const start2 = await req(env, '/api/auth/google');
    const state2 = new URL(start2.headers.get('location') || '').searchParams.get('state')!;
    const stateCookie2 = (start2.headers.get('set-cookie') || '').split(';')[0];

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: 'goog_tok_2' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            sub: 'google_sub_12345',
            email: 'founder@codepocket.dev',
            email_verified: true,
            name: 'Google Founder',
          }),
          { status: 200 }
        )
      );

    const cb2 = await req(env, `/api/auth/google/callback?code=returning_code&state=${state2}`, {
      headers: { Cookie: stateCookie2 },
    });
    expect(cb2.status).toBe(302);
    expect(cb2.headers.get('location')).toBe('/app');
    const sessionCookie2 = (cb2.headers.get('set-cookie') || '').match(/cp_session=[^;,\s]+/)?.[0] || '';
    const chRes2 = await req(env, '/api/channels', { headers: { Cookie: sessionCookie2 } });
    const chData2 = (await chRes2.json()) as { channels: Array<{ type: string }> };
    expect(chData2.channels).toHaveLength(1);
  });

  it('hides Continue with Google on /login and /signup when Google OAuth secrets are not configured', async () => {
    const env = createTestEnv();
    const loginHtml = await (await req(env, '/login')).text();
    const signupHtml = await (await req(env, '/signup')).text();
    expect(loginHtml).not.toContain('/api/auth/google');
    expect(signupHtml).not.toContain('/api/auth/google');

    const startRes = await req(env, '/api/auth/google');
    expect(startRes.status).toBe(302);
    expect(startRes.headers.get('location')).toContain('/login?error=');
  });
});
