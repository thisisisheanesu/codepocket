import { escapeHtml, validateExternalUrl } from '../security';
import { renderPageShell } from './layout';

export interface AuthIntent {
  plan?: 'pocket' | 'team';
  period?: 'monthly' | 'yearly';
  prefillUrl?: string;
  prefillStatus?: number;
}

export function parseAuthIntent(query: {
  plan?: string | undefined;
  period?: string | undefined;
  cycle?: string | undefined;
  prefill_url?: string | undefined;
  prefill_status?: string | undefined;
}): AuthIntent {
  const intent: AuthIntent = {};
  if (query.plan === 'pocket' || query.plan === 'team') {
    intent.plan = query.plan;
    const rawPeriod = query.period || query.cycle;
    intent.period = rawPeriod === 'yearly' ? 'yearly' : 'monthly';
  }
  if (query.prefill_url) {
    const check = validateExternalUrl(query.prefill_url);
    if (check.ok && check.normalizedUrl) {
      intent.prefillUrl = check.normalizedUrl;
    }
  }
  if (query.prefill_status) {
    const code = Number(query.prefill_status);
    if (Number.isInteger(code) && code >= 100 && code <= 599) {
      intent.prefillStatus = code;
    }
  }
  return intent;
}

export function buildIntentQueryString(intent: AuthIntent): string {
  const params = new URLSearchParams();
  if (intent.plan) {
    params.set('plan', intent.plan);
    params.set('period', intent.period || 'monthly');
  }
  if (intent.prefillUrl) {
    params.set('prefill_url', intent.prefillUrl);
    if (intent.prefillStatus) {
      params.set('prefill_status', String(intent.prefillStatus));
    }
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export function buildAppNextUrl(intent: AuthIntent): string {
  const qs = buildIntentQueryString(intent);
  if (intent.plan) {
    return `/app${qs}#billing`;
  }
  if (qs) {
    return `/app${qs}`;
  }
  return '/app';
}

export function sanitizeInternalNextPath(raw: string | undefined): string {
  if (!raw) return '/app';
  const trimmed = raw.trim();
  if (
    trimmed.length > 600 ||
    !trimmed.startsWith('/app') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\r') ||
    trimmed.includes('\n')
  ) {
    return '/app';
  }
  return trimmed;
}

export function renderAuthPage(
  mode: 'login' | 'signup',
  selectedPlan?: string,
  options?: {
    googleEnabled?: boolean;
    errorMessage?: string;
    intent?: AuthIntent;
  }
): string {
  const isSignup = mode === 'signup';
  const googleEnabled = Boolean(options?.googleEnabled);
  const initialError = options?.errorMessage ? escapeHtml(options.errorMessage) : '';
  const intent: AuthIntent = options?.intent || (selectedPlan === 'pocket' || selectedPlan === 'team' ? { plan: selectedPlan, period: 'monthly' } : {});
  const intentQs = buildIntentQueryString(intent);
  const nextUrl = buildAppNextUrl(intent);

  const planPriceLabel =
    intent.plan === 'pocket'
      ? intent.period === 'yearly'
        ? '$48/year'
        : '$5/month'
      : intent.plan === 'team'
        ? intent.period === 'yearly'
          ? '$115/year'
          : '$12/month'
        : '';

  const planNote = intent.plan
    ? `<p class="pill pill-up" style="margin:0 0 12px;">Selected plan: ${escapeHtml(intent.plan.toUpperCase())} (${escapeHtml(planPriceLabel)}) — checkout opens right after sign-in</p>`
    : '';

  const prefillNote = intent.prefillUrl
    ? `<p class="pill pill-up" style="margin:0 0 12px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Monitor ready: <span class="mono">${escapeHtml(intent.prefillUrl)}</span></p>`
    : '';

  const googleHref = `/api/auth/google${intentQs}`;

  const googleBtn = googleEnabled
    ? `<a href="${escapeHtml(googleHref)}" class="btn btn-outline" style="width:100%;justify-content:center;gap:10px;background:#fff;color:#1f2937;border-color:#d1d5db;font-weight:600;margin-bottom:16px;">
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
          </svg>
          Continue with Google
        </a>
        <div style="display:flex;align-items:center;gap:12px;margin:0 0 16px;">
          <div style="flex:1;height:1px;background:var(--border);"></div>
          <span class="muted" style="font-size:0.8rem;">or with email</span>
          <div style="flex:1;height:1px;background:var(--border);"></div>
        </div>`
    : '';

  const body = `
  <section style="padding:64px 0;">
    <div class="container" style="max-width:440px;">
      <div class="card">
        <h1 style="margin:0 0 6px;font-size:1.6rem;">${isSignup ? 'Create your CodePocket account' : 'Welcome back'}</h1>
        <p class="muted" style="margin:0 0 20px;font-size:0.92rem;">
          ${isSignup ? 'Start monitoring up to 3 endpoints free — no credit card required.' : 'Log in to manage your monitors, alerts, and status pages.'}
        </p>
        ${planNote}
        ${prefillNote}
        <div id="auth-error" style="display:${initialError ? 'block' : 'none'};padding:10px 12px;border-radius:8px;background:var(--danger-soft);color:var(--danger);font-size:0.88rem;margin-bottom:14px;">${initialError}</div>
        ${googleBtn}
        <form id="auth-form" style="display:grid;gap:14px;">
          ${
            isSignup
              ? `<div>
            <label class="label" for="name">Name</label>
            <input class="input" id="name" name="name" type="text" placeholder="Alex Rivera" autocomplete="name" />
          </div>`
              : ''
          }
          <div>
            <label class="label" for="email">Work or personal email</label>
            <input class="input" id="email" name="email" type="email" required placeholder="you@yourdomain.com" autocomplete="email" />
          </div>
          <div>
            <label class="label" for="password">Password ${isSignup ? '(min 8 chars)' : ''}</label>
            <input class="input" id="password" name="password" type="password" required minlength="8" placeholder="••••••••" autocomplete="${isSignup ? 'new-password' : 'current-password'}" />
          </div>
          <button id="auth-submit" class="btn btn-primary" type="submit" style="width:100%;margin-top:4px;">
            ${isSignup ? 'Create Account' : 'Log In'}
          </button>
        </form>
        <p class="muted" style="margin:18px 0 0;font-size:0.88rem;text-align:center;">
          ${
            isSignup
              ? `Already have an account? <a href="/login${escapeHtml(intentQs)}" style="color:var(--accent);font-weight:600;">Log in</a>`
              : `New to CodePocket? <a href="/signup${escapeHtml(intentQs)}" style="color:var(--accent);font-weight:600;">Create a free account</a>`
          }
        </p>
      </div>
    </div>
  </section>`;

  const extraScript = `
  <script>
  (function(){
    const form = document.getElementById('auth-form');
    const errBox = document.getElementById('auth-error');
    const btn = document.getElementById('auth-submit');
    const nextUrl = ${JSON.stringify(nextUrl)};
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.style.display = 'none';
      btn.disabled = true;
      const payload = {
        email: document.getElementById('email').value.trim(),
        password: document.getElementById('password').value
      };
      const nameEl = document.getElementById('name');
      if (nameEl) payload.name = nameEl.value.trim();
      try {
        const res = await fetch('${isSignup ? '/api/auth/signup' : '/api/auth/login'}', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) {
          errBox.textContent = data.error || 'Authentication failed';
          errBox.style.display = 'block';
          btn.disabled = false;
          return;
        }
        window.location.href = nextUrl;
      } catch {
        errBox.textContent = 'Network error. Please try again.';
        errBox.style.display = 'block';
        btn.disabled = false;
      }
    });
  })();
  </script>`;

  return renderPageShell({
    title: isSignup ? 'Sign Up — CodePocket' : 'Log In — CodePocket',
    noindex: true,
    user: null,
    body,
    extraScript,
  });
}
