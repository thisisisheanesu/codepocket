import { describe, expect, it } from 'vitest';
import {
  escapeHtml,
  hashPassword,
  sanitizeSlug,
  signSessionToken,
  validateExternalUrl,
  verifyPassword,
  verifySignedSessionToken,
} from '../src/security';

describe('Security & SSRF Protection', () => {
  it('allows valid public HTTPS and HTTP URLs', () => {
    expect(validateExternalUrl('https://api.github.com/status').ok).toBe(true);
    expect(validateExternalUrl('http://example.com/health').ok).toBe(true);
    expect(validateExternalUrl('https://sub.domain.co.zw:8443/ping?ok=1').ok).toBe(true);
  });

  it('blocks localhost, loopback, RFC1918 private IPs, and cloud metadata endpoints', () => {
    const blocked = [
      'http://localhost:3000',
      'http://sub.localhost/admin',
      'http://127.0.0.1/secret',
      'http://127.0.1.1:8080',
      'http://10.0.0.1/internal',
      'http://172.16.0.12/',
      'http://192.168.1.1/',
      'http://169.254.169.254/latest/meta-data/',
      'http://0.0.0.0/',
      'http://100.64.0.1/',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://service.local/health',
      'http://db.internal/',
      'http://[::1]/',
      'http://[fe80::1]/',
      'http://[fc00::1]/',
      'http://[::ffff:127.0.0.1]/',
      'http://2130706433/',
      'file:///etc/passwd',
      'ftp://example.com/file',
      'https://user:pass@example.com/',
    ];

    for (const url of blocked) {
      const res = validateExternalUrl(url);
      expect(res.ok, `Expected SSRF guard to block ${url}`).toBe(false);
    }
  });

  it('hashes and verifies passwords with PBKDF2-SHA256 using unique salts', async () => {
    const h1 = await hashPassword('CorrectHorseBatteryStaple!');
    const h2 = await hashPassword('CorrectHorseBatteryStaple!');

    expect(h1).toMatch(/^pbkdf2_sha256\$100000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    expect(h1).not.toBe(h2);
    expect(await verifyPassword('CorrectHorseBatteryStaple!', h1)).toBe(true);
    expect(await verifyPassword('WrongPassword!', h1)).toBe(false);
    expect(await verifyPassword('CorrectHorseBatteryStaple!', 'invalid$hash')).toBe(false);
  });

  it('signs and verifies session cookies and rejects tampered tokens', async () => {
    const secret = 'super-secret-signing-key-123';
    const signed = await signSessionToken('raw-token-abc', secret);

    expect(await verifySignedSessionToken(signed, secret)).toBe('raw-token-abc');
    expect(await verifySignedSessionToken(signed + '0', secret)).toBeNull();
    expect(await verifySignedSessionToken('tampered.' + signed.split('.')[1], secret)).toBeNull();
    expect(await verifySignedSessionToken(signed, 'wrong-secret')).toBeNull();
  });

  it('rejects obfuscated hex/octal IPs and overly long URLs', () => {
    expect(validateExternalUrl('http://0x7f000001/').ok).toBe(false);
    expect(validateExternalUrl('http://0177.0.0.1/').ok).toBe(false);
    expect(validateExternalUrl('https://example.com/' + 'a'.repeat(2100)).ok).toBe(false);
    expect(validateExternalUrl('').ok).toBe(false);
  });

  it('escapes HTML safely and sanitizes status page slugs', () => {
    expect(escapeHtml(`<script>alert("x'&")</script>`)).toBe(
      '&lt;script&gt;alert(&quot;x&#39;&amp;&quot;)&lt;/script&gt;'
    );
    expect(sanitizeSlug('  Acme API Status!!  ')).toBe('acme-api-status');
    expect(sanitizeSlug('---My_App 2026---')).toBe('my-app-2026');
  });
});
