import type { Context, Next } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { AppVariables, Env, SafeUser, UserRow } from './types';
import {
  hashPassword,
  randomId,
  randomToken,
  sha256Hex,
  signSessionToken,
  verifyPassword,
  verifySignedSessionToken,
} from './security';

export const SESSION_COOKIE_NAME = 'cp_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

function getSessionSecret(env: Env): string {
  return env.SESSION_SECRET || 'codepocket-dev-fallback-secret-do-not-use-in-prod';
}

export function toSafeUser(row: UserRow): SafeUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    plan: row.plan,
    api_key: row.api_key,
    created_at: row.created_at,
  };
}

function isSecureRequest(c: Context<{ Bindings: Env; Variables: AppVariables }>): boolean {
  const url = c.req.url;
  const proto = c.req.header('x-forwarded-proto');
  if (proto === 'https') return true;
  return url.startsWith('https://');
}

export async function createSession(
  c: Context<{ Bindings: Env; Variables: AppVariables }>,
  userId: string
): Promise<string> {
  const rawToken = randomToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + SESSION_TTL_SECONDS;
  const id = randomId('sess');

  await c.env.DB.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?)`
  )
    .bind(id, userId, tokenHash, expiresAt, now)
    .run();

  const signed = await signSessionToken(rawToken, getSessionSecret(c.env));
  setCookie(c, SESSION_COOKIE_NAME, signed, {
    httpOnly: true,
    secure: isSecureRequest(c),
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });

  return signed;
}

export async function destroySession(
  c: Context<{ Bindings: Env; Variables: AppVariables }>
): Promise<void> {
  const cookieVal = getCookie(c, SESSION_COOKIE_NAME);
  if (cookieVal) {
    const rawToken = await verifySignedSessionToken(cookieVal, getSessionSecret(c.env));
    if (rawToken) {
      const tokenHash = await sha256Hex(rawToken);
      await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    }
  }
  deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
}

export async function resolveUserFromRequest(
  c: Context<{ Bindings: Env; Variables: AppVariables }>
): Promise<SafeUser | null> {
  const cookieVal = getCookie(c, SESSION_COOKIE_NAME);
  if (cookieVal) {
    const rawToken = await verifySignedSessionToken(cookieVal, getSessionSecret(c.env));
    if (rawToken) {
      const tokenHash = await sha256Hex(rawToken);
      const now = Math.floor(Date.now() / 1000);
      const row = await c.env.DB.prepare(
        `SELECT u.id, u.email, u.name, u.password_hash, u.plan, u.api_key, u.created_at, u.updated_at
         FROM sessions s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ?`
      )
        .bind(tokenHash, now)
        .first<UserRow>();
      if (row) {
        return toSafeUser(row);
      }
    }
  }

  // Optional Bearer API key authentication (used for Team Incident History API & automation)
  const authHeader = c.req.header('authorization');
  if (authHeader && authHeader.startsWith('Bearer cp_live_')) {
    const apiKey = authHeader.slice('Bearer '.length).trim();
    const row = await c.env.DB.prepare(
      `SELECT id, email, name, password_hash, plan, api_key, created_at, updated_at
       FROM users WHERE api_key = ?`
    )
      .bind(apiKey)
      .first<UserRow>();
    if (row) {
      return toSafeUser(row);
    }
  }

  return null;
}

export async function optionalAuth(
  c: Context<{ Bindings: Env; Variables: AppVariables }>,
  next: Next
): Promise<void | Response> {
  const user = await resolveUserFromRequest(c);
  c.set('user', user);
  await next();
}

export async function requireAuth(
  c: Context<{ Bindings: Env; Variables: AppVariables }>,
  next: Next
): Promise<void | Response> {
  const user = await resolveUserFromRequest(c);
  if (!user) {
    return c.json({ error: 'Authentication required' }, 401);
  }
  c.set('user', user);
  await next();
}

export async function registerUser(
  env: Env,
  input: { email: string; password: string; name?: string }
): Promise<{ ok: true; user: SafeUser } | { ok: false; error: string; status: 400 | 409 }> {
  const email = (input.email || '').trim().toLowerCase();
  const password = input.password || '';
  const name = (input.name || '').trim().slice(0, 80);

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'Please enter a valid email address', status: 400 };
  }
  if (password.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters long', status: 400 };
  }
  if (password.length > 128) {
    return { ok: false, error: 'Password is too long', status: 400 };
  }

  const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?')
    .bind(email)
    .first<{ id: string }>();
  if (existing) {
    return { ok: false, error: 'An account with this email already exists', status: 409 };
  }

  const id = randomId('usr');
  const apiKey = `cp_live_${randomToken(20)}`;
  const passwordHash = await hashPassword(password);
  const now = Math.floor(Date.now() / 1000);

  await env.DB.prepare(
    `INSERT INTO users (id, email, name, password_hash, plan, api_key, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'free', ?, ?, ?)`
  )
    .bind(id, email, name || email.split('@')[0], passwordHash, apiKey, now, now)
    .run();

  // Create default email alert channel so new users get email alerts out-of-the-box
  await env.DB.prepare(
    `INSERT INTO alert_channels (id, user_id, type, name, config_json, is_active, created_at, updated_at)
     VALUES (?, ?, 'email', 'Primary Email', ?, 1, ?, ?)`
  )
    .bind(randomId('chn'), id, JSON.stringify({ to: email }), now, now)
    .run();

  return {
    ok: true,
    user: {
      id,
      email,
      name: name || email.split('@')[0],
      plan: 'free',
      api_key: apiKey,
      created_at: now,
    },
  };
}

export async function authenticateUser(
  env: Env,
  emailRaw: string,
  password: string
): Promise<{ ok: true; user: SafeUser } | { ok: false; error: string }> {
  const email = (emailRaw || '').trim().toLowerCase();
  if (!email || !password) {
    return { ok: false, error: 'Email and password are required' };
  }
  const row = await env.DB.prepare(
    `SELECT id, email, name, password_hash, plan, api_key, created_at, updated_at
     FROM users WHERE email = ?`
  )
    .bind(email)
    .first<UserRow>();

  if (!row) {
    return { ok: false, error: 'Invalid email or password' };
  }

  if (row.password_hash.startsWith('oauth_')) {
    return { ok: false, error: 'This account uses Google Sign-In. Please click "Continue with Google".' };
  }

  const valid = await verifyPassword(password, row.password_hash);
  if (!valid) {
    return { ok: false, error: 'Invalid email or password' };
  }

  return { ok: true, user: toSafeUser(row) };
}

export async function upsertGoogleUser(
  env: Env,
  input: { googleId: string; email: string; name?: string }
): Promise<{ ok: true; user: SafeUser; created: boolean } | { ok: false; error: string }> {
  const googleId = (input.googleId || '').trim();
  const email = (input.email || '').trim().toLowerCase();
  const name = (input.name || '').trim().slice(0, 80);

  if (!googleId || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'Invalid Google profile payload' };
  }

  const now = Math.floor(Date.now() / 1000);

  // 1. Match by google_id first
  const byGoogle = await env.DB.prepare(
    `SELECT id, email, name, password_hash, google_id, plan, api_key, created_at, updated_at
     FROM users WHERE google_id = ?`
  )
    .bind(googleId)
    .first<UserRow>();
  if (byGoogle) {
    return { ok: true, user: toSafeUser(byGoogle), created: false };
  }

  // 2. Match existing email account and link google_id
  const byEmail = await env.DB.prepare(
    `SELECT id, email, name, password_hash, google_id, plan, api_key, created_at, updated_at
     FROM users WHERE email = ?`
  )
    .bind(email)
    .first<UserRow>();
  if (byEmail) {
    await env.DB.prepare('UPDATE users SET google_id = ?, updated_at = ? WHERE id = ?')
      .bind(googleId, now, byEmail.id)
      .run();
    return { ok: true, user: toSafeUser(byEmail), created: false };
  }

  // 3. Create new user + default email alert channel
  const id = randomId('usr');
  const apiKey = `cp_live_${randomToken(20)}`;
  const passwordHash = `oauth_google_${randomToken(32)}`;
  const displayName = name || email.split('@')[0];

  await env.DB.prepare(
    `INSERT INTO users (id, email, name, password_hash, google_id, plan, api_key, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'free', ?, ?, ?)`
  )
    .bind(id, email, displayName, passwordHash, googleId, apiKey, now, now)
    .run();

  await env.DB.prepare(
    `INSERT INTO alert_channels (id, user_id, type, name, config_json, is_active, created_at, updated_at)
     VALUES (?, ?, 'email', 'Primary Email', ?, 1, ?, ?)`
  )
    .bind(randomId('chn'), id, JSON.stringify({ to: email }), now, now)
    .run();

  return {
    ok: true,
    created: true,
    user: {
      id,
      email,
      name: displayName,
      plan: 'free',
      api_key: apiKey,
      created_at: now,
    },
  };
}
