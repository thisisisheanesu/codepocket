import { escapeHtml } from '../security';
import type { SafeUser } from '../types';

export const BRAND_LOGO_SVG = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <rect x="2" y="2" width="20" height="20" rx="6" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8"/>
  <path d="M6.5 13h2.8l1.6-4.2 2.4 6.4 1.5-3.2H17.5" stroke="#10b981" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const FAVICON_DATA_URI =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"><rect width="24" height="24" rx="6" fill="#0b0f17"/><path d="M5.5 13h3l1.7-4.5 2.6 7 1.7-3.5H18.5" stroke="#10b981" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  );

export const BASE_CSS = `
:root {
  --bg: #0b0f17;
  --bg-elev: #111827;
  --bg-subtle: #161f30;
  --border: #223047;
  --text: #f1f5f9;
  --text-muted: #94a3b8;
  --accent: #10b981;
  --accent-hover: #34d399;
  --btn-primary-text: #06281e;
  --accent-soft: rgba(16, 185, 129, 0.14);
  --blue: #38bdf8;
  --danger: #ef4444;
  --danger-soft: rgba(239, 68, 68, 0.14);
  --warn: #f59e0b;
  --warn-soft: rgba(245, 158, 11, 0.14);
  --shadow: 0 12px 32px rgba(0, 0, 0, 0.32);
  --radius: 12px;
  --font-sans: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
[data-theme="light"] {
  --bg: #f8fafc;
  --bg-elev: #ffffff;
  --bg-subtle: #f1f5f9;
  --border: #e2e8f0;
  --text: #0f172a;
  --text-muted: #475569;
  --accent: #047857;
  --accent-hover: #065f46;
  --btn-primary-text: #ffffff;
  --accent-soft: rgba(4, 120, 87, 0.12);
  --blue: #0284c7;
  --danger: #dc2626;
  --danger-soft: rgba(220, 38, 38, 0.1);
  --warn: #d97706;
  --warn-soft: rgba(217, 119, 6, 0.12);
  --shadow: 0 10px 28px rgba(15, 23, 42, 0.08);
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: var(--bg);
  color: var(--text);
  font-family: var(--font-sans);
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}
a { color: inherit; text-decoration: none; }
code, pre, .mono { font-family: var(--font-mono); }
.container { width: 100%; max-width: 1120px; margin: 0 auto; padding: 0 20px; }
.nav {
  position: sticky; top: 0; z-index: 40;
  background: color-mix(in srgb, var(--bg) 88%, transparent);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--border);
}
.nav-inner {
  display: flex; align-items: center; justify-content: space-between;
  height: 64px; gap: 16px;
}
.brand {
  display: inline-flex; align-items: center; gap: 10px;
  font-weight: 700; font-size: 1.08rem; letter-spacing: -0.02em;
}
.brand-badge {
  font-size: 0.72rem; font-weight: 600; padding: 2px 7px; border-radius: 999px;
  background: var(--accent-soft); color: var(--accent);
}
.nav-links { display: flex; align-items: center; gap: 18px; font-size: 0.92rem; color: var(--text-muted); }
.nav-links a:hover { color: var(--text); }
.nav-actions { display: flex; align-items: center; gap: 10px; }
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  padding: 9px 16px; border-radius: 9px; font-weight: 600; font-size: 0.9rem;
  border: 1px solid transparent; cursor: pointer; transition: all 0.15s ease;
  background: var(--bg-subtle); color: var(--text);
}
.btn:hover { filter: brightness(1.06); }
.btn:disabled { opacity: 0.55; cursor: not-allowed; }
.btn-primary { background: var(--accent); color: var(--btn-primary-text); font-weight: 700; }
.btn-primary:hover { background: var(--accent-hover); filter: none; }
.btn-outline { background: transparent; border-color: var(--border); color: var(--text); }
.btn-outline:hover { background: var(--bg-subtle); }
.btn-danger { background: var(--danger-soft); color: var(--danger); border-color: color-mix(in srgb, var(--danger) 35%, transparent); }
.btn-sm { padding: 6px 11px; font-size: 0.82rem; border-radius: 7px; }
.card {
  background: var(--bg-elev);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 22px;
  box-shadow: var(--shadow);
}
.pill {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 3px 10px; border-radius: 999px; font-size: 0.78rem; font-weight: 600;
}
.pill-up { background: var(--accent-soft); color: var(--accent); }
.pill-down { background: var(--danger-soft); color: var(--danger); }
.pill-paused { background: var(--bg-subtle); color: var(--text-muted); }
.pill-warn { background: var(--warn-soft); color: var(--warn); }
.dot { width: 8px; height: 8px; border-radius: 999px; display: inline-block; background: currentColor; }
.input, .select, .textarea {
  width: 100%; padding: 10px 12px; border-radius: 8px;
  border: 1px solid var(--border); background: var(--bg); color: var(--text);
  font-size: 0.93rem; font-family: inherit;
}
.input:focus, .select:focus, .textarea:focus {
  outline: none; border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-soft);
}
.label { display: block; font-size: 0.83rem; font-weight: 600; margin-bottom: 6px; color: var(--text-muted); }
.muted { color: var(--text-muted); }
.grid { display: grid; gap: 18px; }
.grid-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.grid-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.grid-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.table-wrap { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
th, td { text-align: left; padding: 11px 12px; border-bottom: 1px solid var(--border); }
th { color: var(--text-muted); font-weight: 600; font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.04em; }
.bars { display: flex; gap: 3px; align-items: stretch; height: 28px; }
.bar { flex: 1; border-radius: 3px; background: var(--border); min-width: 4px; transition: transform 0.1s ease; }
.bar:hover { transform: scaleY(1.12); }
.bar-up { background: var(--accent); }
.bar-degraded { background: var(--warn); }
.bar-down { background: var(--danger); }
.footer {
  border-top: 1px solid var(--border);
  padding: 36px 0;
  margin-top: 72px;
  color: var(--text-muted);
  font-size: 0.88rem;
}
.footer-inner { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 16px; }
@media (max-width: 860px) {
  .grid-2, .grid-3, .grid-4 { grid-template-columns: 1fr; }
  .nav-links { display: none; }
}
@media (max-width: 520px) {
  .brand-badge, .hide-xs { display: none; }
}
`;

export const THEME_SCRIPT = `
<script>
(function(){
  const saved = localStorage.getItem('cp_theme');
  if (saved === 'light' || saved === 'dark') {
    document.documentElement.setAttribute('data-theme', saved);
  }
  window.__toggleTheme = function() {
    const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    const next = cur === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('cp_theme', next);
  };
})();
</script>`;

export function renderPageShell(opts: {
  title: string;
  description?: string;
  canonicalPath?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  noindex?: boolean;
  user?: SafeUser | null;
  body: string;
  extraCss?: string;
  extraScript?: string;
  hideFooter?: boolean;
}): string {
  const siteOrigin = 'https://codepocket.dev';
  const title = escapeHtml(opts.title);
  const rawDesc =
    opts.description ||
    'Monitor websites and APIs with 1-minute checks, JSON assertions, and Telegram, Discord, Slack or email alerts. 25 monitors for $5/mo, or start with 3 free.';
  const desc = escapeHtml(rawDesc);
  const canonicalUrl = opts.canonicalPath
    ? `${siteOrigin}${opts.canonicalPath.startsWith('/') ? opts.canonicalPath : '/' + opts.canonicalPath}`
    : '';
  const ogTitle = escapeHtml(opts.ogTitle || opts.title);
  const ogDesc = escapeHtml(opts.ogDescription || rawDesc);
  const ogImage = escapeHtml(opts.ogImage || `${siteOrigin}/og.svg`);
  const ogUrl = escapeHtml(canonicalUrl || `${siteOrigin}/`);

  const navRight = opts.user
    ? `<a class="btn btn-sm btn-primary" href="/app">Dashboard</a>
       <button class="btn btn-sm btn-outline hide-xs" type="button" onclick="window.__toggleTheme()" title="Toggle theme">Theme</button>`
    : `<a class="btn btn-sm btn-outline" href="/login">Log in</a>
       <a class="btn btn-sm btn-primary" href="/signup">Start free</a>
       <button class="btn btn-sm btn-outline hide-xs" type="button" onclick="window.__toggleTheme()" title="Toggle theme">Theme</button>`;

  return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <meta name="description" content="${desc}" />
  <link rel="icon" type="image/svg+xml" href="${FAVICON_DATA_URI}" />
  ${canonicalUrl ? `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />` : ''}
  ${opts.noindex ? `<meta name="robots" content="noindex, nofollow" />` : ''}
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="CodePocket" />
  <meta property="og:title" content="${ogTitle}" />
  <meta property="og:description" content="${ogDesc}" />
  <meta property="og:url" content="${ogUrl}" />
  <meta property="og:image" content="${ogImage}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${ogTitle}" />
  <meta name="twitter:description" content="${ogDesc}" />
  <meta name="twitter:image" content="${ogImage}" />
  <style>${BASE_CSS}${opts.extraCss || ''}</style>
  ${THEME_SCRIPT}
</head>
<body>
  <header class="nav">
    <div class="container nav-inner">
      <a class="brand" href="/">
        ${BRAND_LOGO_SVG}
        <span>CodePocket</span>
        <span class="brand-badge">codepocket.dev</span>
      </a>
      <nav class="nav-links">
        <a href="/#ping">Live Check</a>
        <a href="/#pricing">Pricing</a>
        <a href="/tools/api-latency-test">API Tester</a>
        <a href="/tools/ssl-checker">SSL Checker</a>
        <a href="/vs/uptimerobot">Compare</a>
      </nav>
      <div class="nav-actions">${navRight}</div>
    </div>
  </header>
  <main>${opts.body}</main>
  ${
    opts.hideFooter
      ? ''
      : `<footer class="footer">
    <div class="container footer-inner">
      <div style="display:flex;align-items:center;gap:10px;">
        ${BRAND_LOGO_SVG}
        <span><strong>CodePocket</strong> — Uptime &amp; JSON API monitoring for indie developers.</span>
      </div>
      <div style="display:flex;gap:16px;flex-wrap:wrap;">
        <a href="/vs/uptimerobot">vs UptimeRobot</a>
        <a href="/vs/betterstack">vs Better Stack</a>
        <a href="/tools/ssl-checker">SSL Checker</a>
        <a href="/tools/api-latency-test">API Latency Test</a>
        <a href="/#pricing">Pricing</a>
        <a href="/terms">Terms</a>
        <a href="/privacy">Privacy</a>
        <a href="mailto:support@codepocket.dev">support@codepocket.dev</a>
      </div>
    </div>
  </footer>`
  }
  ${opts.extraScript || ''}
</body>
</html>`;
}
