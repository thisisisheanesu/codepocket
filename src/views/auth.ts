import { escapeHtml } from '../security';
import { renderPageShell } from './layout';

export function renderAuthPage(mode: 'login' | 'signup', selectedPlan?: string): string {
  const isSignup = mode === 'signup';
  const planNote =
    isSignup && (selectedPlan === 'pocket' || selectedPlan === 'team')
      ? `<p class="pill pill-up" style="margin:0 0 16px;">Selected plan: ${escapeHtml(selectedPlan.toUpperCase())} (upgrade right inside dashboard)</p>`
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
        <div id="auth-error" style="display:none;padding:10px 12px;border-radius:8px;background:var(--danger-soft);color:var(--danger);font-size:0.88rem;margin-bottom:14px;"></div>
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
              ? 'Already have an account? <a href="/login" style="color:var(--accent);font-weight:600;">Log in</a>'
              : 'New to CodePocket? <a href="/signup" style="color:var(--accent);font-weight:600;">Create a free account</a>'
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
        window.location.href = '/app';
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
    user: null,
    body,
    extraScript,
  });
}
