// FORMIS Pay Int. — merchant profile, authentication and Supabase REST client.
// No third-party scripts: everything talks to Supabase over plain fetch.
(() => {
  'use strict';

  const cfg = window.FPI_CONFIG || {};
  const base = String(cfg.supabaseUrl || '').replace(/\/+$/, '');
  const key = String(cfg.supabaseKey || '');

  const { t } = window.PayUI;

  // "Created by formis.space" — the same badge as /badge.js, built without inline styles (CSP).
  function formisBadge(className = '') {
    const node = document.createElement('a');
    node.className = `fbadge ${className}`.trim();
    node.href = 'https://formis.space/?utm_source=formis-pay-int&utm_medium=badge';
    node.target = '_blank';
    node.rel = 'noopener';
    node.setAttribute('aria-label', 'Created by FORMIS, formis.space');
    const by = document.createElement('span');
    by.className = 'fbadge__by';
    by.textContent = t('Created by');
    const name = document.createElement('span');
    name.textContent = 'formis.space';
    node.append(by, name);
    return node;
  }

  function configProblem() {
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) {
      return t('Supabase URL is not set in /int/config.js.');
    }
    if (!key || key.startsWith('YOUR-')) return t('Supabase key is not set in /int/config.js.');
    if (key.startsWith('sb_secret_')) return t('A SECRET key is in /int/config.js. Replace it with the publishable key and rotate the secret now.');
    const parts = key.split('.');
    if (parts.length === 3) {
      try {
        const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
        if (payload.role && payload.role !== 'anon') {
          return t('The service_role key is in /int/config.js. Replace it with the anon key and rotate the service key now.');
        }
      } catch {
        return t('The Supabase key in /int/config.js looks broken.');
      }
    }
    return '';
  }

  // ---------- HTTP ----------

  class ApiError extends Error {
    constructor(message, status, code) {
      super(message);
      this.status = status;
      this.code = code || '';
    }
  }

  async function http(path, { method = 'GET', body, token, headers = {}, signal } = {}) {
    const problem = configProblem();
    if (problem) throw new ApiError(problem, 0, 'config');

    const init = {
      method,
      headers: { apikey: key, ...headers },
      signal: signal || AbortSignal.timeout(30000),
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    };
    if (token) init.headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    let response;
    try {
      response = await fetch(`${base}${path}`, init);
    } catch {
      throw new ApiError(t('Network error. Check your connection and try again.'), 0, 'network');
    }

    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }

    if (!response.ok) {
      const message = (data && (data.msg || data.message || data.error_description || data.error)) || t('Request failed ({status})', { status: response.status });
      const code = (data && (data.code || data.error_code || data.error)) || '';
      throw new ApiError(String(message), response.status, String(code));
    }

    return data;
  }

  // ---------- Auth session (admin only) ----------

  const SESSION_KEY = document.currentScript?.dataset.sessionKey || 'fpi.session';
  let session = null;
  let refreshing = null;

  function loadSession() {
    try {
      const raw = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      if (raw && typeof raw.access_token === 'string' && typeof raw.refresh_token === 'string') session = raw;
    } catch {
      session = null;
    }
    return session;
  }

  function saveSession(data) {
    if (!data || !data.access_token) return null;
    const expiresIn = Number(data.expires_in) || 3600;
    session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Number(data.expires_at) || Math.floor(Date.now() / 1000) + expiresIn,
      email: (data.user && data.user.email) || (session && session.email) || '',
    };
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch {
      // private mode: the session lives in memory only
    }
    return session;
  }

  function clearSession() {
    session = null;
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
  }

  async function refreshSession() {
    if (!session) return null;
    if (!refreshing) {
      refreshing = http('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        body: { refresh_token: session.refresh_token },
      })
        .then((data) => saveSession(data))
        .catch((err) => {
          if (err.status >= 400 && err.status < 500) clearSession();
          throw err;
        })
        .finally(() => {
          refreshing = null;
        });
    }
    return refreshing;
  }

  async function accessToken() {
    if (!session) return null;
    if (session.expires_at - 60 <= Math.floor(Date.now() / 1000)) await refreshSession();
    return session ? session.access_token : null;
  }

  function redirectUrl() {
    return `${window.location.origin}/int/`;
  }

  const auth = {
    accessToken,
    get session() {
      return session;
    },
    load: loadSession,
    clear: clearSession,

    async signIn(email, password) {
      const data = await http('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
      return saveSession(data);
    },

    async signUp(email, password, invite) {
      const data = await http(`/auth/v1/signup?redirect_to=${encodeURIComponent(redirectUrl())}`, {
        method: 'POST',
        body: { email, password, data: { invite } },
      });
      if (data && data.access_token) saveSession(data);
      return data;
    },

    async recover(email) {
      await http(`/auth/v1/recover?redirect_to=${encodeURIComponent(redirectUrl())}`, { method: 'POST', body: { email } });
    },

    async setPassword(password) {
      const token = await accessToken();
      await http('/auth/v1/user', { method: 'PUT', token, body: { password } });
    },

    async signOut() {
      const token = session && session.access_token;
      clearSession();
      if (token) await http('/auth/v1/logout?scope=local', { method: 'POST', token }).catch(() => {});
    },

    // Reads tokens Supabase puts in the URL hash after email links.
    fromHash() {
      const hash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : '';
      if (!/(^|&)(access_token|error)=/.test(hash)) return null;
      const params = new URLSearchParams(hash);
      history.replaceState(null, '', window.location.pathname + window.location.search);
      if (params.get('error')) {
        return { error: params.get('error_description') || params.get('error') };
      }
      saveSession({
        access_token: params.get('access_token'),
        refresh_token: params.get('refresh_token'),
        expires_in: params.get('expires_in'),
        expires_at: params.get('expires_at'),
      });
      return { type: params.get('type') || '' };
    },
  };

  // ---------- Data API ----------

  async function rest(path, options = {}) {
    let token = options.anon ? null : await accessToken();
    try {
      return await http(`/rest/v1/${path}`, { ...options, token: token || undefined });
    } catch (err) {
      if (err.status === 401 && session && !options.anon && !options.retried) {
        await refreshSession().catch(() => null);
        if (!session) throw new ApiError(t('Your session has ended. Please sign in again.'), 401, 'session');
        token = session.access_token;
        return http(`/rest/v1/${path}`, { ...options, token });
      }
      throw err;
    }
  }

  function rpc(name, args = {}, options = {}) {
    return rest(`rpc/${name}`, { method: 'POST', body: args, ...options });
  }

  const db = {
    select(table, query) {
      return rest(`${table}?${query}`);
    },
    insert(table, row) {
      return rest(`${table}?select=*`, { method: 'POST', body: row, headers: { Prefer: 'return=representation' } }).then((rows) => rows[0]);
    },
    update(table, id, patch) {
      return rest(`${table}?id=eq.${encodeURIComponent(id)}&select=*`, {
        method: 'PATCH',
        body: patch,
        headers: { Prefer: 'return=representation' },
      }).then((rows) => {
        if (!rows || !rows.length) throw new ApiError(t('Not found or no access.'), 404, 'not_found');
        return rows[0];
      });
    },
    remove(table, id) {
      return rest(`${table}?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    },
  };

  // Inspect a small sample so saved images get the same layout as new uploads.
  function logoAppearance(img) {
    const ratio = img.naturalWidth / img.naturalHeight;
    const sample = document.createElement('canvas');
    sample.width = Math.max(1, Math.round(96 * Math.min(1, ratio)));
    sample.height = Math.max(1, Math.round(96 / Math.max(1, ratio)));
    const ctx = sample.getContext('2d');
    ctx.drawImage(img, 0, 0, sample.width, sample.height);
    const pixels = ctx.getImageData(0, 0, sample.width, sample.height).data;
    let alpha = 0;
    let brightness = 0;
    let flatEdge = true;
    for (let i = 0; i < pixels.length; i += 4) {
      const weight = pixels[i + 3] / 255;
      alpha += weight;
      brightness += weight * (0.213 * pixels[i] + 0.715 * pixels[i + 1] + 0.072 * pixels[i + 2]);
      const x = (i / 4) % sample.width;
      if (x === 0 || x === sample.width - 1) {
        for (let c = 0; c < 3; c++) {
          if (Math.abs(pixels[i + c] - pixels[c]) > 15) flatEdge = false;
        }
      }
    }

    const transparent = alpha < sample.width * sample.height * 0.98;
    const wide = ratio >= 1.45;
    // Older uploads may already include a solid backdrop around the wordmark.
    const solid = !transparent && flatEdge && ratio >= 2.4;
    const layout = !wide ? 'icon' : transparent || solid ? 'wordmark' : 'cover';
    const light = transparent ? brightness < 112 * alpha : solid && pixels[1] > 150;
    return { layout, light, background: solid ? `rgb(${pixels[0]},${pixels[1]},${pixels[2]})` : '' };
  }

  function merchantImage(host, source) {
    const existing = host.querySelector('.merchant-logo');
    if (existing && existing.src === source) return;
    existing?.remove();
    delete host.dataset.art;
    host.classList.remove('light-logo-bg');
    host.style.removeProperty('background-color');
    if (!source || !/^data:image\/(webp|png);base64,/.test(source)) return;

    const img = window.PayUI.make('img', 'merchant-logo');
    img.alt = '';
    img.hidden = true;
    img.addEventListener('load', () => {
      if (img.parentNode !== host) return;
      const { layout, light, background } = logoAppearance(img);
      host.dataset.art = layout;
      host.classList.toggle('light-logo-bg', light);
      if (background) host.style.backgroundColor = background;
      img.hidden = false;
    }, { once: true });
    img.addEventListener('error', () => img.remove(), { once: true });
    host.prepend(img);
    img.src = source;
  }

  // The dashboard preview and public page render the same user-supplied profile.
  function merchantProfile({ name, organization, description, website, logoData }, banner, details) {
    const { make, button, safeUrl, icon } = window.PayUI;
    let title = banner.querySelector('.merchant-name');
    if (!title) {
      title = make('div', 'merchant-name');
      banner.replaceChildren(title);
    }
    title.replaceChildren(make('strong', '', name));
    if (organization && organization !== name) title.append(make('span', '', organization));
    merchantImage(banner, logoData);

    details.replaceChildren();
    if (description) {
      const copy = make('p', 'merchant-copy', description);
      details.append(copy);
      const brief = Array.from(description.split('\n', 3).join('\n')).slice(0, 140).join('').trimEnd();
      if (brief.length < description.trimEnd().length) {
        const more = button('', 'merchant-toggle');
        function expand(open) {
          copy.textContent = open ? description : brief + '…';
          more.textContent = open ? t('Show less') : t('Read more');
          more.setAttribute('aria-expanded', String(open));
        }
        expand(false);
        more.addEventListener('click', () => expand(more.getAttribute('aria-expanded') !== 'true'));
        details.append(more);
      }
    }
    const url = safeUrl(website);
    if (url) {
      const site = make('a', 'merchant-site', url.hostname);
      site.href = url.href;
      site.target = '_blank';
      site.rel = 'noopener noreferrer';
      site.append(icon('external'));
      details.append(site);
    }
  }

  window.FPI = Object.freeze({
    merchantProfile,
    merchantImage,
    config: cfg,
    ...window.PayUI,
    formisBadge,
    configProblem,
    ApiError,
    auth,
    rpc,
    db,
  });
})();
