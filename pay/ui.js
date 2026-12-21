// Shared presentation for the studio checkout, merchant pages and dashboard.
(() => {
  'use strict';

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
    const url = new URL(window.location.href);
    url.searchParams.set('lang', next);
    history.replaceState(null, '', url.pathname + url.search + url.hash);
    window.location.reload();
  }

  function langSwitch() {
    const node = make('label', 'lang-btn');
    const select = make('select');
    select.setAttribute('aria-label', t('Language'));
    select.append(new Option('English', 'en'), new Option('Русский', 'ru'));
    select.value = lang;
    select.addEventListener('change', () => setLang(select.value));
    node.append(icon('globe'), select.selectedOptions[0].text, icon('down'), select);
    return node;
  }

  const locale = lang === 'ru' ? 'ru-RU' : 'en-GB';

  // ---------- DOM ----------

  const paths = {
    globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2c5.6 5.7 5.6 14.3 0 20-5.6-5.7-5.6-14.3 0-20Z',
    down: 'm6 9 6 6 6-6',
    back: 'M20 12H4m7-7-7 7 7 7',
    external: 'M6 18 18 6M7 6h11v11',
    check: 'm4 12 5 5L20 6',
    clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 6v6l4 2',
    help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9.2 9a2.85 2.85 0 1 1 4 2.6C12 12.2 12 12.7 12 14m0 3h.01',
    headset: 'M3 15v-4a9 9 0 1 1 18 0v6q0 4-4 4h-4M3 12h3q1 0 1 1v4q0 1-1 1H5q-2 0-2-2ZM21 12h-3q-1 0-1 1v4q0 1 1 1h3',
    hash: 'M5 8h16M3 16h16M10 3 6 21M18 3l-4 18',
    paste: 'M9 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3M9 3h6v4H9zM8 12h8M8 16h5',
    search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Zm-2 5.5 5 5',
    email: 'M4 5h16a2 2 0 0 1 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM3 7l9 6 9-6',
    lock: 'M6 10h12q2 0 2 2v8q0 2-2 2H6q-2 0-2-2v-8q0-2 2-2ZM7 10V7a5 5 0 1 1 10 0v3m-5 5v2',
    eye: 'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    hidden: 'M2 2l20 20M9 5.3q7-2 13 6.7l-2.3 3M6 6.9Q4 8.4 2 12q6 9.5 14.4 5.8M10 10a3 3 0 0 0 4 4',
    upload: 'M12 16V3m-6 6 6-6 6 6M3 15v4q0 2 2 2h14q2 0 2-2v-4',
    page: 'M3 4h18v16H3ZM3 9h18M7 6.5h.01M10 6.5h.01',
    plus: 'M4 12h16M12 4v16',
    users: 'M15 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM3 21v-2q0-4 5-4h6q5 0 5 4v2M19 5q5 3 0 6m1 4q3 1 3 5',
  };

  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'icon icon--' + name);
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', paths[name]);
    svg.append(path);
    return svg;
  }

  function inputRow(control, symbol, action) {
    const row = make('div', 'input-row');
    row.append(icon(symbol), control);
    if (action) row.append(action);
    return row;
  }

  function progressSteps(list) {
    list.setAttribute('aria-label', t('Payment progress'));
    [t('Order'), t('Country'), t('Payment'), t('Done')].forEach((label, i) => {
      const step = make('li');
      if (i === 0) step.setAttribute('aria-current', 'step');
      step.append(make('span', '', i + 1), make('b', '', label));
      list.append(step);
    });
  }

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


  window.PayUI = Object.freeze({
    lang, locale, t, langSwitch, make, button, icon, inputRow, progressSteps, safeUrl, copyText, copyButton, countries, countryName, formatMoney,
  });
})();
