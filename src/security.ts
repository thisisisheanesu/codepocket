const encoder = new TextEncoder();

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function fromHex(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) {
    throw new Error('Invalid hex string');
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function randomId(prefix = ''): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = toHex(bytes);
  return prefix ? `${prefix}_${hex}` : hex;
}

export function randomToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

export function timingSafeEqual(a: string, b: string): boolean {
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

export async function sha256Hex(input: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(input));
  return toHex(new Uint8Array(hash));
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return toHex(new Uint8Array(sig));
}

export async function hmacSha256Base64(secretBytes: Uint8Array, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  const bytes = new Uint8Array(sig);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

// PBKDF2-SHA256 password hashing (native Web Crypto in CF Workers & Node 24)
const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_HASH_BITS = 256;

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    PBKDF2_HASH_BITS
  );
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(new Uint8Array(derived))}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') {
    return false;
  }
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 1_000_000) {
    return false;
  }
  let salt: Uint8Array;
  try {
    salt = fromHex(parts[2]);
  } catch {
    return false;
  }
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    PBKDF2_HASH_BITS
  );
  const computedHex = toHex(new Uint8Array(derived));
  return timingSafeEqual(computedHex, parts[3]);
}

// Signed cookie tokens: <rawToken>.<hmacHex>
export async function signSessionToken(rawToken: string, secret: string): Promise<string> {
  const sig = await hmacSha256Hex(secret, rawToken);
  return `${rawToken}.${sig}`;
}

export async function verifySignedSessionToken(
  cookieVal: string,
  secret: string
): Promise<string | null> {
  const dotIdx = cookieVal.indexOf('.');
  if (dotIdx <= 0 || dotIdx !== cookieVal.lastIndexOf('.')) {
    return null;
  }
  const rawToken = cookieVal.slice(0, dotIdx);
  const sig = cookieVal.slice(dotIdx + 1);
  if (!rawToken || !sig) return null;
  const expected = await hmacSha256Hex(secret, rawToken);
  if (!timingSafeEqual(sig, expected)) return null;
  return rawToken;
}

// SSRF protection for URLs checked by CodePocket
function isBlockedIPv4Octets(a: number, b: number, c: number, d: number): boolean {
  if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  if (a === 0) return true; // 0.0.0.0/8 "this network"
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast + reserved + broadcast
  return false;
}

function parseIPv4(host: string): [number, number, number, number] | null {
  // Standard dotted quad
  const dotted = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (dotted) {
    return [Number(dotted[1]), Number(dotted[2]), Number(dotted[3]), Number(dotted[4])];
  }
  // Single integer IP (e.g., 2130706433 for 127.0.0.1) or hex (0x7f000001)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    const val = Number(host);
    if (Number.isFinite(val) && val >= 0 && val <= 0xffffffff) {
      return [
        (val >>> 24) & 0xff,
        (val >>> 16) & 0xff,
        (val >>> 8) & 0xff,
        val & 0xff,
      ];
    }
  }
  return null;
}

function isBlockedIPv6(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host.includes(':')) return false;

  // Strip zone id if present
  const clean = host.split('%')[0];
  if (clean === '::' || clean === '::1' || clean === '0:0:0:0:0:0:0:1' || clean === '0:0:0:0:0:0:0:0') {
    return true;
  }
  // IPv4-mapped IPv6 ::ffff:a.b.c.d or ::ffff:xxxx:xxxx
  const mappedDotted = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i.exec(clean);
  if (mappedDotted) {
    const octets = parseIPv4(mappedDotted[1]);
    return !octets || isBlockedIPv4Octets(...octets);
  }
  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(clean);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    return isBlockedIPv4Octets((hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff);
  }
  // Unique Local (fc00::/7 -> fc.. or fd..), Link-local (fe80::/10 -> fe8..feb), Multicast (ff..)
  if (/^(fc|fd|fe8|fe9|fea|feb|ff)/i.test(clean)) {
    return true;
  }
  // 0000:: prefix or ::xxxx unspecified/compat
  if (clean.startsWith('::') || clean.startsWith('0:')) {
    return true;
  }
  return false;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

const BLOCKED_SUFFIXES = [
  '.localhost',
  '.local',
  '.localdomain',
  '.internal',
  '.home.arpa',
  '.lan',
];

export interface UrlValidationResult {
  ok: boolean;
  normalizedUrl?: string;
  error?: string;
}

export function validateExternalUrl(rawInput: string): UrlValidationResult {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'URL is required' };
  }
  if (trimmed.length > 2048) {
    return { ok: false, error: 'URL is too long (max 2048 characters)' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL format. Include https:// or http://' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// URLs are allowed' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Credentials inside the URL are not allowed' };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostname) {
    return { ok: false, error: 'URL must include a valid hostname' };
  }

  if (BLOCKED_HOSTNAMES.has(hostname)) {
    return { ok: false, error: 'Private or localhost targets are blocked for security' };
  }
  if (BLOCKED_SUFFIXES.some((s) => hostname.endsWith(s))) {
    return { ok: false, error: 'Internal or local network domains are blocked for security' };
  }

  // IPv6 check
  if (hostname.includes(':') || hostname.startsWith('[')) {
    if (isBlockedIPv6(hostname)) {
      return { ok: false, error: 'Private or loopback IPv6 addresses are blocked' };
    }
  } else {
    // IPv4 (including decimal/hex/octal)
    const ipv4 = parseIPv4(hostname);
    if (ipv4) {
      if (isBlockedIPv4Octets(...ipv4)) {
        return { ok: false, error: 'Private, loopback, or metadata IP addresses are blocked' };
      }
    } else if (/^0\d+\./.test(hostname) || /\.\d*0x/i.test(hostname)) {
      return { ok: false, error: 'Obfuscated IP addresses are not allowed' };
    } else if (!hostname.includes('.')) {
      return { ok: false, error: 'Hostname must be a public domain name' };
    }
  }

  return { ok: true, normalizedUrl: parsed.toString() };
}

export function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}
