// FORMIS Pay Int. — shared code: DOM helpers, countries, money, Supabase REST client.
// No third-party scripts: everything talks to Supabase over plain fetch.
(() => {
  'use strict';

  const cfg = window.FPI_CONFIG || {};
  const base = String(cfg.supabaseUrl || '').replace(/\/+$/, '');
  const key = String(cfg.supabaseKey || '');

  // ---------- Language ----------

  const LANGS = ['en', 'ru'];
  const LANG_KEY = 'fpi.lang';

  function detectLang() {
    const fromUrl = new URLSearchParams(window.location.search).get('lang');
    if (LANGS.includes(fromUrl)) {
      try {
        localStorage.setItem(LANG_KEY, fromUrl);
      } catch {
        // ignore
      }
      return fromUrl;
    }
    try {
      const saved = localStorage.getItem(LANG_KEY);
      if (LANGS.includes(saved)) return saved;
    } catch {
      // ignore
    }
    return /^(ru|uk|be|kk|ky|uz|hy|az|ka|tg)\b/i.test(navigator.language || '') ? 'ru' : 'en';
  }

  const lang = detectLang();
  const dictionary = (window.FPI_I18N && window.FPI_I18N[lang]) || {};
  document.documentElement.lang = lang;

  // t('Hello, {name}', { name }) — English text is the key; missing keys fall back to English.
  function t(text, vars) {
    const template = Object.prototype.hasOwnProperty.call(dictionary, text) ? dictionary[text] : text;
    if (!vars) return template;
    return template.replace(/\{(\w+)\}/g, (match, name) => (Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match));
  }

  function setLang(next) {
    if (!LANGS.includes(next)) return;
    try {
      localStorage.setItem(LANG_KEY, next);
    } catch {
      // ignore
    }
    // Drop ?lang= and reload: a hash-only change would not reload the admin panel.
    const url = new URL(window.location.href);
    url.searchParams.delete('lang');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
    window.location.reload();
  }

  function langSwitch() {
    const next = lang === 'ru' ? 'en' : 'ru';
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'lang-btn';
    node.textContent = next.toUpperCase();
    node.setAttribute('aria-label', next === 'ru' ? 'Русский' : 'English');
    node.title = next === 'ru' ? 'Русский' : 'English';
    node.addEventListener('click', () => setLang(next));
    return node;
  }

  const locale = lang === 'ru' ? 'ru-RU' : 'en-GB';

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

  // ---------- DOM ----------

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function button(text, className = 'btn', onClick) {
    const node = make('button', className, text);
    node.type = 'button';
    if (onClick) node.addEventListener('click', onClick);
    return node;
  }

  function safeUrl(value, httpsOnly = true) {
    try {
      const url = new URL(String(value || '').trim());
      const ok = httpsOnly ? url.protocol === 'https:' : ['http:', 'https:'].includes(url.protocol);
      return ok && !url.username && !url.password ? url : null;
    } catch {
      return null;
    }
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  function copyButton(getText, label = t('Copy'), className = 'detail__copy') {
    const node = button(label, className);
    node.addEventListener('click', async () => {
      const ok = await copyText(typeof getText === 'function' ? getText() : getText);
      node.textContent = ok ? t('Copied') : t('Select and copy');
      setTimeout(() => {
        node.textContent = label;
      }, 1600);
    });
    return node;
  }

  // ---------- Countries ----------

  const countryCodes = 'AD AE AF AG AI AL AM AO AR AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CK CL CM CN CO CR CU CV CW CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MQ MR MS MT MU MV MW MX MY MZ NA NC NE NG NI NL NO NP NR NZ OM PA PE PF PG PH PK PL PM PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VG VI VN VU WS XK YE YT ZA ZM ZW'.split(' ');

  let regionNames = null;
  try {
    regionNames = new Intl.DisplayNames([lang], { type: 'region' });
  } catch {
    regionNames = null;
  }

  function countryName(code) {
    try {
      return (regionNames && regionNames.of(code)) || code;
    } catch {
      return code;
    }
  }

  const countries = countryCodes
    .map((code) => ({ code, name: countryName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name, lang));

  // ---------- Money ----------

  function formatMoney(value, currency) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '—';
    try {
      return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        minimumFractionDigits: Number.isInteger(number) ? 0 : 2,
        maximumFractionDigits: 2,
      }).format(number);
    } catch {
      return `${number.toFixed(2)} ${currency}`;
    }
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
      signal,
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

  const SESSION_KEY = 'fpi.session';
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

  window.FPI = Object.freeze({
    config: cfg,
    lang,
    locale,
    t,
    langSwitch,
    formisBadge,
    configProblem,
    make,
    button,
    safeUrl,
    copyText,
    copyButton,
    countries,
    countryName,
    formatMoney,
    ApiError,
    auth,
    rpc,
    db,
  });
})();
