// FORMIS Pay Int. — owner & admin panel: /int/
(() => {
  'use strict';

  const F = window.FPI;
  const { make, button, copyButton, countries, countryName, formatMoney, auth, rpc, db, t } = F;

  const appRoot = document.getElementById('app');
  const who = document.getElementById('who');

  const CURRENCIES = ['USD', 'EUR', 'GBP', 'RUB', 'UAH', 'KZT', 'BYN', 'UZS', 'KGS', 'AMD', 'GEL', 'AZN', 'TRY', 'PLN', 'CZK', 'CHF', 'SEK', 'NOK', 'DKK', 'CAD', 'AUD', 'NZD', 'AED', 'SAR', 'ILS', 'INR', 'CNY', 'JPY', 'KRW', 'SGD', 'HKD', 'THB', 'IDR', 'MYR', 'VND', 'PHP', 'BRL', 'MXN', 'ARS', 'CLP', 'COP', 'ZAR', 'NGN', 'EGP'];
  const KINDS = { card: t('Card / bank details'), link: t('Payment link'), cert: t('Gift card certificates'), other: t('Other') };
  const STAGES = { new: t('New'), in_progress: t('In progress'), done: t('Done'), cancelled: t('Cancelled') };
  const PHASES = {
    paid: [t('Paid'), 'paid'],
    wait: [t('In progress'), 'paid'],
    deposit: [t('Awaiting deposit'), 'unpaid'],
    final: [t('Awaiting final payment'), 'unpaid'],
    full: [t('Awaiting payment'), 'unpaid'],
    unpriced: [t('No price'), 'muted'],
    cancelled: [t('Cancelled'), 'error'],
  };
  const ORDER_RE = /^[A-Z0-9][A-Z0-9-]{2,23}$/;
  const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/;
  const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;

  const app = { profile: null, projects: [], newReports: new Map(), renderId: 0 };

  // =====================================================================
  // Small helpers
  // =====================================================================

  let uid = 0;

  function field(labelText, control, hint) {
    const wrap = make('div', 'field');
    const label = make('label', 'label', labelText);
    if (!control.id) control.id = `f${++uid}`;
    label.htmlFor = control.id;
    wrap.append(label, control);
    if (hint) wrap.append(make('p', 'hint', hint));
    return wrap;
  }

  function input(value = '', options = {}) {
    const node = make('input', `input${options.small ? ' input--sm' : ''}`);
    node.type = options.type || 'text';
    node.value = value === null || value === undefined ? '' : String(value);
    if (options.placeholder) node.placeholder = options.placeholder;
    if (options.maxLength) node.maxLength = options.maxLength;
    if (options.inputMode) node.inputMode = options.inputMode;
    if (options.autocomplete) node.autocomplete = options.autocomplete;
    if (options.required) node.required = true;
    node.spellcheck = false;
    return node;
  }

  function textarea(value = '', options = {}) {
    const node = make('textarea', 'input textarea');
    node.value = value || '';
    if (options.rows) node.rows = options.rows;
    if (options.maxLength) node.maxLength = options.maxLength;
    if (options.placeholder) node.placeholder = options.placeholder;
    if (options.minHeight) node.style.minHeight = options.minHeight;
    return node;
  }

  function select(options, value) {
    const node = make('select', 'input select');
    options.forEach(([optionValue, label]) => {
      const option = make('option', '', label);
      option.value = optionValue;
      node.append(option);
    });
    node.value = value;
    return node;
  }

  function checkbox(labelText, checked) {
    const wrap = make('label', 'check');
    const box = make('input');
    box.type = 'checkbox';
    box.checked = Boolean(checked);
    wrap.append(box, labelText);
    return { wrap, box };
  }

  function notice(text = '', kind = '') {
    const node = make('p', `notice ${kind}`.trim(), text);
    node.hidden = !text;
    return node;
  }

  function showError(node, err) {
    node.textContent = typeof err === 'string' ? err : errorText(err);
    node.hidden = false;
    node.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function statusPill(text, kind) {
    return make('span', `status status--${kind}`, text);
  }

  function link(text, href, className = '') {
    const node = make('a', className, text);
    node.href = href;
    return node;
  }

  function externalLink(text, href, className = '') {
    const node = link(text, href, className);
    node.target = '_blank';
    node.rel = 'noopener noreferrer';
    return node;
  }

  function fmtDate(value) {
    if (!value) return '—';
    try {
      return new Date(value).toLocaleString(F.locale, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch {
      return String(value);
    }
  }

  function randomCode(length) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    return [...bytes].map((b) => alphabet[b % 32]).join('');
  }

  function publicUrl(project, orderNumber) {
    const url = `${window.location.origin}/int/p/${project.slug}`;
    return orderNumber ? `${url}?order=${encodeURIComponent(orderNumber)}` : url;
  }

  function slugify(text) {
    return String(text)
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32)
      .replace(/-+$/g, '');
  }

  function parseMoney(text) {
    const clean = String(text).trim().replace(/\s+/g, '').replace(',', '.');
    if (!clean) return null;
    if (!/^\d{1,10}(\.\d{1,2})?$/.test(clean)) return NaN;
    return Number(clean);
  }

  function busy(btn, on, text) {
    if (on) {
      btn.dataset.label = btn.textContent;
      btn.textContent = text || t('Saving…');
      btn.disabled = true;
    } else {
      btn.textContent = btn.dataset.label || btn.textContent;
      btn.disabled = false;
    }
  }

  function go(hash) {
    if (window.location.hash === hash) render();
    else window.location.hash = hash;
  }

  let toastTimer = null;

  function toast(text, error = false) {
    let node = document.querySelector('.toast');
    if (!node) {
      node = make('div', 'toast');
      node.setAttribute('role', 'status');
      document.body.append(node);
    }
    node.className = `toast${error ? ' toast--error' : ''}`;
    node.textContent = text;
    node.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      node.hidden = true;
    }, 3200);
  }

  function confirmDialog({ title, text = '', confirm = t('Confirm'), danger = false, typed = '' }) {
    return new Promise((resolve) => {
      const dialog = make('dialog', 'dialog');
      const head = make('div', 'panel__head');
      const body = make('div', 'panel__body');
      const actions = make('div', 'actions');
      const ok = button(confirm, danger ? 'btn btn--danger' : 'btn');
      const cancel = button(t('Cancel'), 'btn btn--ghost');
      let typedInput = null;

      head.append(make('p', 'label', t('Please confirm')), make('h2', 'panel__title', title));
      if (text) body.append(make('p', 'hint', text));

      if (typed) {
        typedInput = input('', { placeholder: typed, autocomplete: 'off' });
        body.append(field(t('Type “{text}” to confirm', { text: typed }), typedInput));
        ok.disabled = true;
        typedInput.addEventListener('input', () => {
          ok.disabled = typedInput.value.trim() !== typed;
        });
      }

      actions.append(ok, cancel);
      body.append(actions);
      dialog.append(head, body);
      document.body.append(dialog);

      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        if (dialog.open) dialog.close();
        dialog.remove();
        resolve(value);
      };

      ok.addEventListener('click', () => finish(true));
      cancel.addEventListener('click', () => finish(false));
      dialog.addEventListener('cancel', (event) => {
        event.preventDefault();
        finish(false);
      });

      dialog.showModal();
      (typedInput || cancel).focus();
    });
  }

  function errorText(err) {
    const message = String((err && err.message) || '');
    const code = String((err && err.code) || '');

    if (['network', 'config', 'session', 'not_found'].includes(code)) return message;

    if (code === '23505') {
      if (/slug/.test(message)) return t('This address is already taken. Choose another one.');
      if (/number/.test(message)) return t('An order with this number already exists.');
      return t('This already exists.');
    }

    if (code === '23514' || code === '22023') {
      const known = [
        [/projects_slug/, t('Address: 3–32 characters, lowercase latin letters, digits and single dashes.')],
        [/contact_email/, t('Contact email is not valid.')],
        [/orders_number/, t('Order number: 3–24 characters, latin letters, digits and dashes.')],
        [/methods_check|details/, t('A payment link must start with https:// and contain no spaces.')],
        [/total/, t('Total must be a number from 0 to 9 999 999 999.')],
        [/title|name_check/, t('Name is required (up to 60 characters).')],
      ];
      for (const [pattern, text] of known) if (pattern.test(message)) return text;
      return /^new row|violates/.test(message) ? t('Some values are not valid. Check the form.') : t(message);
    }

    if (code === '42501') return message && !/permission denied/i.test(message) ? t(message) : t('You do not have access to this.');
    if (code === 'P0002') return t(message);

    if (code === 'invalid_credentials' || /invalid login/i.test(message)) return t('Wrong email or password.');
    if (code === 'email_not_confirmed' || /not confirmed/i.test(message)) return t('Confirm your email first: open the link we sent you.');
    if (code === 'user_already_exists' || /already (been )?registered/i.test(message)) return t('This email is already registered. Sign in instead.');
    if (code === 'weak_password' || /password/i.test(message)) return t('This password is too weak. Use at least 10 characters with letters and digits.');
    if (code === 'same_password') return t('The new password must be different from the old one.');
    if ((err && err.status === 429) || /rate limit|too many/i.test(message)) return t('Too many attempts. Please wait a few minutes.');
    if (/database error saving new user/i.test(message) || code === 'unexpected_failure') return t('This invite is not valid, already used, or made for another email.');

    return t('Something went wrong. Please try again.');
  }

  function isSessionError(err) {
    return err && (err.code === 'session' || err.status === 401);
  }

  function handleFatal(err) {
    if (isSessionError(err)) {
      app.profile = null;
      auth.clear();
      who.hidden = true;
      renderAuth('login', { error: t('Your session has ended. Please sign in again.') });
      return true;
    }
    return false;
  }

  // =====================================================================
  // Payment math (mirror of private.order_plan in SQL — display only)
  // =====================================================================

  function orderPhase(order, project) {
    const pct = order.deposit_percent === null || order.deposit_percent === undefined ? project.deposit_percent : order.deposit_percent;
    if (order.paid) return 'paid';
    if (order.stage === 'cancelled') return 'cancelled';
    if (order.total === null || order.total === undefined) return 'unpriced';
    const total = Number(order.total);
    const single = pct === 0 || pct === 100;
    const deposit = single ? total : Math.round(total * pct) / 100;
    if (single) return order.deposit_paid || total <= 0 ? 'paid' : 'full';
    if (!order.deposit_paid) return deposit <= 0 ? 'paid' : 'deposit';
    if (order.stage === 'done') return total - deposit <= 0 ? 'paid' : 'final';
    return 'wait';
  }

  // =====================================================================
  // Auth screens
  // =====================================================================

  function authCard(label, title, body) {
    const stage = make('div', 'stage');
    const card = make('article', 'card card--auth');
    const panel = make('section', 'panel');
    const head = make('div', 'panel__head');
    head.append(make('p', 'label', label), make('h1', 'panel__title', title));
    panel.append(head, body);
    card.append(panel);
    stage.append(card, F.formisBadge('fbadge--float'));
    appRoot.replaceChildren(stage);
  }

  function renderFatal(text) {
    const body = make('div', 'panel__body');
    body.append(notice(text, 'notice--error'));
    authCard('FORMIS Pay Int.', t('Not configured'), body);
  }

  function renderAuth(mode = 'login', options = {}) {
    who.hidden = true;
    const form = make('form', 'panel__body');
    const error = notice(options.error || '', 'notice--error');
    const info = notice(options.message || '', 'notice--ok');
    const submit = make('button', 'btn');
    const switches = make('div', 'switch');
    submit.type = 'submit';

    const email = input(options.email || '', { type: 'email', autocomplete: 'email', maxLength: 200, placeholder: 'you@example.com' });
    const password = input('', { type: 'password', autocomplete: mode === 'login' ? 'current-password' : 'new-password', maxLength: 72 });
    const repeat = input('', { type: 'password', autocomplete: 'new-password', maxLength: 72 });

    function switchLink(text, target) {
      const node = button(text, 'link-btn', () => renderAuth(target, { email: email.value.trim() }));
      switches.append(node);
    }

    let handler;

    if (mode === 'login') {
      submit.textContent = t('Sign in');
      form.append(make('p', 'hint', t('FORMIS Pay Int. lets you run your own payment page: your orders, countries, instructions and payment details. Access is by invite only.')));
      form.append(field(t('Email'), email), field(t('Password'), password), info, error, submit, switches);
      switchLink(t('I have an invite'), 'signup');
      switchLink(t('Forgot password?'), 'forgot');

      handler = async () => {
        if (!EMAIL_RE.test(email.value.trim()) || !password.value) throw new Error(t('Enter your email and password.'));
        await auth.signIn(email.value.trim(), password.value);
        await enterApp();
      };
      authCard('FORMIS Pay Int.', t('Sign in'), form);
    } else if (mode === 'signup') {
      const inviteFromUrl = new URLSearchParams(window.location.search).get('invite') || '';
      const invite = input(options.invite || inviteFromUrl, { maxLength: 40, placeholder: 'FPI-XXXX-XXXX-XXXX-XXXX', autocomplete: 'off' });
      invite.classList.add('mono');
      submit.textContent = t('Create account');
      form.append(
        field(t('Invite code'), invite),
        field(t('Email'), email, t('If the invite was made for a specific email, use that one.')),
        field(t('Password'), password, t('At least 10 characters.')),
        field(t('Repeat password'), repeat),
        info,
        error,
        submit,
        switches
      );
      switchLink(t('I already have an account'), 'login');

      handler = async () => {
        const code = invite.value.trim().toUpperCase();
        const mail = email.value.trim().toLowerCase();
        if (!/^FPI-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) throw new Error(t('Enter the invite code exactly as you received it.'));
        if (!EMAIL_RE.test(mail)) throw new Error(t('Enter a valid email.'));
        if (password.value.length < 10) throw new Error(t('Password must be at least 10 characters.'));
        if (password.value !== repeat.value) throw new Error(t('Passwords do not match.'));

        const check = await rpc('check_invite', { p_code: code, p_email: mail }, { anon: true });
        if (!check || !check.ok) {
          const texts = {
            rate_limited: t('Too many attempts. Please wait 15 minutes.'),
            email: t('This invite was made for another email.'),
          };
          throw new Error(texts[check && check.error] || t('This invite is not valid, already used, or expired.'));
        }

        const result = await auth.signUp(mail, password.value, code);
        if (result && result.access_token) {
          history.replaceState(null, '', '/int/');
          await enterApp(t('Welcome to FORMIS Pay Int.!'));
          return;
        }
        history.replaceState(null, '', '/int/');
        renderAuth('login', { email: mail, message: t('Almost done! We sent you an email. Open the link in it to confirm your account, then sign in.') });
      };
      authCard('FORMIS Pay Int.', t('Create account'), form);
    } else if (mode === 'forgot') {
      submit.textContent = t('Send reset link');
      form.append(make('p', 'hint', t('We will send a link to set a new password.')), field(t('Email'), email), info, error, submit, switches);
      switchLink(t('Back to sign in'), 'login');

      handler = async () => {
        if (!EMAIL_RE.test(email.value.trim())) throw new Error(t('Enter a valid email.'));
        await auth.recover(email.value.trim());
        renderAuth('login', { email: email.value.trim(), message: t('If this email has an account, we sent a link to reset the password.') });
      };
      authCard('FORMIS Pay Int.', t('Reset password'), form);
    } else if (mode === 'reset') {
      submit.textContent = t('Save new password');
      form.append(field(t('New password'), password, t('At least 10 characters.')), field(t('Repeat password'), repeat), info, error, submit);

      handler = async () => {
        if (password.value.length < 10) throw new Error(t('Password must be at least 10 characters.'));
        if (password.value !== repeat.value) throw new Error(t('Passwords do not match.'));
        await auth.setPassword(password.value);
        await enterApp(t('Password updated.'));
      };
      authCard('FORMIS Pay Int.', t('Set a new password'), form);
    }

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      error.hidden = true;
      info.hidden = true;
      busy(submit, true, t('Please wait…'));
      try {
        await handler();
      } catch (err) {
        showError(error, err instanceof F.ApiError ? errorText(err) : err.message);
        busy(submit, false);
      }
    });

    const first = form.querySelector('input:not([type=hidden])');
    if (first && !first.value) first.focus({ preventScroll: true });
    else if (mode === 'login') password.focus({ preventScroll: true });
  }

  // =====================================================================
  // Session & data
  // =====================================================================

  async function loadProjects() {
    const [projects, reports] = await Promise.all([
      db.select('projects', `select=*&owner_id=eq.${app.profile.id}&order=created_at.asc`),
      db.select('reports', 'select=project_id&status=eq.new&limit=2000'),
    ]);
    app.projects = projects || [];
    app.newReports = new Map();
    (reports || []).forEach((row) => app.newReports.set(row.project_id, (app.newReports.get(row.project_id) || 0) + 1));
  }

  function replaceProject(project) {
    const index = app.projects.findIndex((item) => item.id === project.id);
    if (index >= 0) app.projects[index] = project;
    else app.projects.push(project);
  }

  function renderWho() {
    const email = make('span', 'who__email', app.profile.email);
    const out = button(t('Sign out'), 'link-btn', async () => {
      app.profile = null;
      await auth.signOut();
      window.location.hash = '';
      renderAuth('login', { message: t('You are signed out.') });
    });
    who.replaceChildren(email);
    if (app.profile.role === 'admin') who.append(make('span', 'brand__tag', t('Admin')));
    who.append(out);
    who.hidden = false;
  }

  async function enterApp(message) {
    const profile = await rpc('my_profile');
    if (!profile || !profile.id) {
      await auth.signOut();
      renderAuth('login', { error: t('This account has no access to FORMIS Pay Int.') });
      return;
    }
    if (profile.blocked) {
      await auth.signOut();
      renderAuth('login', { error: t('This account is blocked. Contact FORMIS if you think this is a mistake.') });
      return;
    }
    app.profile = profile;
    await loadProjects();
    renderWho();
    if (message) toast(message);
    render();
  }

  // =====================================================================
  // Layout & routing
  // =====================================================================

  function route() {
    return window.location.hash
      .replace(/^#\/?/, '')
      .split('/')
      .filter(Boolean)
      .map((part) => {
        try {
          return decodeURIComponent(part);
        } catch {
          return '';
        }
      });
  }

  function sideItem(text, href, current, extra) {
    const node = link('', href, 'side__item');
    node.append(make('span', '', text));
    if (extra) node.append(extra);
    if (current) node.setAttribute('aria-current', 'page');
    return node;
  }

  function sidebar(ctx) {
    const side = make('aside', 'side');
    const pages = make('div', 'side__group');
    pages.append(make('p', 'label', t('Payment pages')));

    app.projects.forEach((project) => {
      const count = app.newReports.get(project.id) || 0;
      const extra = count ? make('span', 'count', String(count)) : project.status !== 'active' ? make('code', '', t(project.status)) : null;
      pages.append(sideItem(project.name, `#/p/${project.id}/orders`, ctx.project && ctx.project.id === project.id, extra));
    });

    pages.append(sideItem(t('+ New payment page'), '#/new', ctx.page === 'new'));
    side.append(pages);

    const account = make('div', 'side__group');
    account.append(make('p', 'label', t('Account')), sideItem(t('Password'), '#/account', ctx.page === 'account'));
    side.append(account);

    if (app.profile.role === 'admin') {
      const admin = make('div', 'side__group');
      admin.append(
        make('p', 'label', t('FORMIS admin')),
        sideItem(t('Invites'), '#/admin/invites', ctx.admin === 'invites'),
        sideItem(t('Users'), '#/admin/users', ctx.admin === 'users'),
        sideItem(t('All payment pages'), '#/admin/pages', ctx.admin === 'pages')
      );
      side.append(admin);
    }

    side.append(F.formisBadge('fbadge--side'));
    return side;
  }

  function mount(ctx, build) {
    const id = ++app.renderId;
    const shell = make('div', 'shell');
    const board = make('section', 'board');
    board.append(make('p', 'loading', t('Loading')));
    shell.append(sidebar(ctx), board);
    appRoot.replaceChildren(shell);

    Promise.resolve()
      .then(() => build(board, () => id === app.renderId))
      .catch((err) => {
        if (id !== app.renderId || handleFatal(err)) return;
        const view = make('div', 'view');
        view.append(notice(errorText(err), 'notice--error'), button(t('Try again'), 'btn btn--ghost btn--sm', render));
        board.replaceChildren(view);
      });
  }

  function render() {
    if (!app.profile) return;
    const [a, b, c, d] = route();

    if (a === 'admin' && app.profile.role === 'admin') {
      const tab = ['invites', 'users', 'pages'].includes(b) ? b : 'invites';
      return mount({ admin: tab }, (board, alive) => adminView(board, alive, tab));
    }

    if (a === 'new') return mount({ page: 'new' }, (board) => newProjectView(board));
    if (a === 'account') return mount({ page: 'account' }, (board) => accountView(board));

    if (a === 'p') {
      const project = app.projects.find((item) => item.id === b);
      if (project) {
        const tab = ['orders', 'methods', 'countries', 'reports', 'settings'].includes(c) ? c : 'orders';
        return mount({ project }, (board, alive) => projectView(board, alive, project, tab, d));
      }
    }

    if (app.projects.length) {
      go(`#/p/${app.projects[0].id}/orders`);
      return;
    }

    mount({ page: 'welcome' }, (board) => welcomeView(board));
  }

  window.addEventListener('hashchange', () => {
    if (/(^#|&)(access_token|error)=/.test(window.location.hash)) boot();
    else render();
  });

  // =====================================================================
  // Welcome & new project
  // =====================================================================

  function boardHead(title, extra = []) {
    const head = make('div', 'board__head');
    head.append(make('h1', 'board__title', title), ...extra);
    return head;
  }

  function welcomeView(board) {
    const view = make('div', 'view');
    const empty = make('div', 'empty');
    empty.append(
      make('p', 'view__title', t('Create your first payment page')),
      make('p', 'hint', t('A payment page has its own address, orders, countries and payment instructions. Your clients enter their order number, choose a country and see how to pay you.')),
      link(t('Create a payment page'), '#/new', 'btn')
    );
    view.append(empty);
    board.replaceChildren(boardHead(t('Hi, {name}', { name: app.profile.email.split('@')[0] })), view);
  }

  function newProjectView(board) {
    const view = make('div', 'view');
    const form = make('form', 'form');
    const error = notice('', 'notice--error');
    const name = input('', { maxLength: 60, placeholder: t('My Studio') });
    const slug = input('', { maxLength: 32, placeholder: 'my-studio', autocomplete: 'off' });
    const currency = select(CURRENCIES.map((code) => [code, code]), 'USD');
    const percent = input('50', { inputMode: 'numeric', maxLength: 3 });
    const submit = make('button', 'btn', t('Create payment page'));
    const preview = make('p', 'hint mono');
    let slugTouched = false;

    submit.type = 'submit';
    slug.classList.add('mono');

    function updatePreview() {
      preview.textContent = `${window.location.origin}/int/p/${slug.value || '…'}`;
    }

    name.addEventListener('input', () => {
      if (!slugTouched) slug.value = slugify(name.value);
      updatePreview();
    });
    slug.addEventListener('input', () => {
      slugTouched = true;
      slug.value = slug.value.toLowerCase().replace(/[^a-z0-9-]/g, '');
      updatePreview();
    });
    updatePreview();

    const grid = make('div', 'grid2');
    grid.append(
      field(t('Currency'), currency),
      field(t('Deposit, %'), percent, t('0 or 100 = the client pays everything at once.'))
    );

    form.append(
      field(t('Name'), name, t('Shown to your clients at the top of the page.')),
      field(t('Address'), slug, t('3–32 characters: latin letters, digits, dashes.')),
      preview,
      grid,
      error,
      make('div', 'form__actions')
    );
    form.lastChild.append(submit);

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      error.hidden = true;
      const pct = Number(percent.value);
      if (!name.value.trim()) return showError(error, t('Enter a name.'));
      if (!SLUG_RE.test(slug.value) || slug.value.includes('--')) return showError(error, t('Address: 3–32 characters, lowercase latin letters, digits and single dashes.'));
      if (!Number.isInteger(pct) || pct < 0 || pct > 100) return showError(error, t('Deposit must be a whole number from 0 to 100.'));

      busy(submit, true, t('Creating…'));
      try {
        const project = await db.insert('projects', {
          name: name.value.trim(),
          slug: slug.value,
          currency: currency.value,
          deposit_percent: pct,
        });
        replaceProject(project);
        toast(t('Payment page created. Now choose the countries.'));
        go(`#/p/${project.id}/countries`);
      } catch (err) {
        if (handleFatal(err)) return;
        showError(error, err);
        busy(submit, false);
      }
    });

    view.append(form);
    board.replaceChildren(boardHead(t('New payment page')), view);
    name.focus({ preventScroll: true });
  }

  function accountView(board) {
    const view = make('div', 'view');
    const form = make('form', 'form');
    const error = notice('', 'notice--error');
    const password = input('', { type: 'password', autocomplete: 'new-password', maxLength: 72 });
    const repeat = input('', { type: 'password', autocomplete: 'new-password', maxLength: 72 });
    const submit = make('button', 'btn', t('Change password'));
    submit.type = 'submit';

    form.append(
      make('p', 'hint', t('Signed in as {email}.', { email: app.profile.email })),
      field(t('New password'), password, t('At least 10 characters.')),
      field(t('Repeat password'), repeat),
      error,
      submit
    );

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      error.hidden = true;
      if (password.value.length < 10) return showError(error, t('Password must be at least 10 characters.'));
      if (password.value !== repeat.value) return showError(error, t('Passwords do not match.'));
      busy(submit, true);
      try {
        await auth.setPassword(password.value);
        form.reset();
        toast(t('Password changed.'));
      } catch (err) {
        if (handleFatal(err)) return;
        showError(error, err);
      }
      busy(submit, false);
    });

    view.append(form);
    board.replaceChildren(boardHead(t('Account')), view);
  }

  // =====================================================================
  // Project
  // =====================================================================

  async function projectView(board, alive, project, tab, sub) {
    const count = app.newReports.get(project.id) || 0;
    const url = publicUrl(project);
    const linkRow = make('div', 'board__link');
    linkRow.append(externalLink(url, url), copyButton(url, t('Copy link'), 'btn btn--ghost btn--sm'));
    if (project.status === 'paused') linkRow.append(statusPill(t('Paused'), 'unpaid'));
    if (project.status === 'suspended') linkRow.append(statusPill(t('Suspended by FORMIS'), 'error'));

    const nav = make('nav', 'nav');
    [
      ['orders', t('Orders')],
      ['methods', t('Payment methods')],
      ['countries', t('Countries')],
      ['reports', t('Payments to check')],
      ['settings', t('Settings')],
    ].forEach(([key, label]) => {
      const item = link(label, `#/p/${project.id}/${key}`);
      if (key === 'reports' && count) item.append(make('span', 'count', String(count)));
      if (key === tab) item.setAttribute('aria-current', 'page');
      nav.append(item);
    });

    const head = boardHead(project.name, [linkRow, nav]);
    const view = make('div', 'view');
    view.append(make('p', 'loading', t('Loading')));
    board.replaceChildren(head, view);

    const views = { orders: ordersTab, methods: methodsTab, countries: countriesTab, reports: reportsTab, settings: settingsTab };
    await views[tab](view, alive, project, sub);
  }

  // ---------- Orders ----------

  async function ordersTab(view, alive, project, sub) {
    if (sub === 'new') return orderForm(view, project, null);

    if (sub) {
      const rows = await db.select('orders', `select=*&id=eq.${encodeURIComponent(sub)}&project_id=eq.${project.id}`);
      if (!alive()) return;
      if (!rows.length) {
        view.replaceChildren(notice(t('Order not found.'), 'notice--error'), link(t('Back to orders'), `#/p/${project.id}/orders`, 'btn btn--ghost btn--sm'));
        return;
      }
      return orderForm(view, project, rows[0]);
    }

    const [orders, methods] = await Promise.all([
      db.select('orders', `select=*&project_id=eq.${project.id}&order=created_at.desc&limit=1000`),
      db.select('methods', `select=id,enabled&project_id=eq.${project.id}`),
    ]);
    if (!alive()) return;

    const parts = [];
    const ready = project.countries.length && methods.some((m) => m.enabled);

    if (!ready || !orders.length) {
      const list = make('ol', 'checklist');
      const steps = [
        [project.countries.length > 0, t('Choose the countries your clients pay from'), `#/p/${project.id}/countries`],
        [methods.some((m) => m.enabled), t('Add a payment method with instructions'), `#/p/${project.id}/methods/new`],
        [orders.length > 0, t('Create the first order'), `#/p/${project.id}/orders/new`],
        [false, t('Send the client the payment link from the order page'), ''],
      ];
      steps.forEach(([done, text, href]) => {
        const item = make('li', done ? 'is-done' : '', text);
        if (!done && href) item.append(link(t('Open →'), href));
        list.append(item);
      });
      parts.push(make('p', 'view__title', t('Set up this page')), list);
    }

    const toolbar = make('div', 'toolbar');
    const search = input('', { placeholder: t('Search by order or client'), small: true });
    search.type = 'search';
    const filter = select(
      [
        ['all', t('All orders')],
        ['due', t('Waiting for payment')],
        ['wait', t('In progress')],
        ['paid', t('Paid')],
        ['unpriced', t('No price')],
        ['cancelled', t('Cancelled')],
      ],
      'all'
    );
    filter.classList.add('input--sm');
    toolbar.append(search, filter, link(t('+ New order'), `#/p/${project.id}/orders/new`, 'btn btn--sm'));

    const wrap = make('div', 'table-wrap');
    const table = make('table', 'table');
    const thead = make('thead');
    const headRow = make('tr');
    [t('Order'), t('Client'), t('Total'), t('Status'), t('Created')].forEach((text, index) => {
      const th = make('th', index === 2 ? 'num' : '', text);
      headRow.append(th);
    });
    thead.append(headRow);
    const tbody = make('tbody');
    table.append(thead, tbody);
    wrap.append(table);
    const empty = notice('');

    function draw() {
      const query = search.value.trim().toLowerCase();
      const mode = filter.value;
      const shown = orders.filter((order) => {
        const phase = orderPhase(order, project);
        if (mode === 'due' && !['deposit', 'final', 'full'].includes(phase)) return false;
        if (mode !== 'all' && mode !== 'due' && phase !== mode) return false;
        return !query || order.number.toLowerCase().includes(query) || order.client.toLowerCase().includes(query);
      });

      tbody.replaceChildren(
        ...shown.map((order) => {
          const row = make('tr', 'is-link');
          const href = `#/p/${project.id}/orders/${order.id}`;
          const [label, kind] = PHASES[orderPhase(order, project)];
          const numberCell = make('td', 'mono');
          numberCell.append(link(order.number, href));
          const statusCell = make('td');
          statusCell.append(statusPill(label, kind));
          row.append(
            numberCell,
            make('td', '', order.client || '—'),
            make('td', 'num', order.total === null ? '—' : formatMoney(order.total, project.currency)),
            statusCell,
            make('td', 'muted', fmtDate(order.created_at))
          );
          row.addEventListener('click', (event) => {
            if (event.target.closest('a')) return;
            go(href);
          });
          return row;
        })
      );

      wrap.hidden = !shown.length;
      empty.textContent = orders.length ? t('No orders match.') : t('No orders yet.');
      empty.hidden = Boolean(shown.length);
    }

    search.addEventListener('input', draw);
    filter.addEventListener('change', draw);
    parts.push(toolbar, wrap, empty);
    if (orders.length >= 1000) parts.push(make('p', 'hint', t('Showing the latest 1000 orders. Use search to find older ones by number.')));

    view.replaceChildren(...parts);
    draw();
  }

  async function orderForm(view, project, order) {
    const isNew = !order;
    const form = make('form', 'form');
    const error = notice('', 'notice--error');
    const number = input(order ? order.number : randomCode(6), { maxLength: 24, autocomplete: 'off' });
    const generate = button(t('New number'), 'btn btn--ghost btn--sm', () => {
      number.value = randomCode(6);
    });
    const client = input(order ? order.client : '', { maxLength: 80, placeholder: t('Name or @username') });
    const total = input(order && order.total !== null ? order.total : '', { inputMode: 'decimal', maxLength: 14, placeholder: t('Amount in {currency}', { currency: project.currency }) });
    const percent = input(order && order.deposit_percent !== null ? order.deposit_percent : '', {
      inputMode: 'numeric',
      maxLength: 3,
      placeholder: t('Default: {percent}%', { percent: project.deposit_percent }),
    });
    const stage = select(Object.entries(STAGES), order ? order.stage : 'new');
    const deposit = checkbox(t('Deposit received'), order && order.deposit_paid);
    const paid = checkbox(t('Fully paid'), order && order.paid);
    const note = textarea(order ? order.note : '', { rows: 3, maxLength: 1000, placeholder: t('Only you see this note.') });
    const submit = make('button', 'btn', isNew ? t('Create order') : t('Save'));

    number.classList.add('mono');
    number.addEventListener('input', () => {
      number.value = number.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
    });
    submit.type = 'submit';

    const numberField = field(t('Order number'), number, t('Random numbers are harder to guess. Letters, digits, dashes; 3–24 characters.'));
    const numberRow = make('div', 'field__row');
    numberField.replaceChild(numberRow, number);
    numberRow.append(number);
    if (isNew) numberRow.append(generate);

    const money = make('div', 'grid2');
    money.append(field(t('Total, {currency}', { currency: project.currency }), total, t('Leave empty if the price is not set yet.')), field(t('Deposit, %'), percent, t('Empty = page default.')));

    const flags = make('div', 'section');
    flags.append(make('p', 'section__title', t('Status')), field(t('Stage'), stage, t('The final payment opens for the client when the stage is Done.')), deposit.wrap, paid.wrap);

    const actions = make('div', 'form__actions');
    actions.append(submit, link(t('Back to orders'), `#/p/${project.id}/orders`, 'btn btn--ghost'));

    const parts = [];

    if (!isNew) {
      const [label, kind] = PHASES[orderPhase(order, project)];
      const head = make('div', 'item__head');
      head.append(make('p', 'view__title mono', order.number), statusPill(label, kind));
      parts.push(head);

      const share = make('div', 'section');
      const url = publicUrl(project, order.number);
      const row = make('div', 'detail__row');
      row.append(make('div', 'detail__value', url), copyButton(url));
      share.append(make('p', 'section__title', t('Payment link for the client')), row);
      if (order.country || order.method_id) {
        let methodTitle = '';
        if (order.method_id) {
          const rows = await db.select('methods', `select=title&id=eq.${order.method_id}`).catch(() => []);
          methodTitle = rows[0] ? rows[0].title : '';
        }
        const chosen = [order.country ? countryName(order.country) : '', methodTitle].filter(Boolean).join(' · ');
        share.append(make('p', 'hint', t('Client chose: {choice}', { choice: chosen })));
      }
      parts.push(share);
    }

    form.append(numberField, field(t('Client'), client, t('Shown to the client partly hidden, e.g. “Jo***”.')), money, flags, field(t('Private note'), note), error, actions);
    parts.push(form);

    if (!isNew) {
      const danger = make('div', 'section section--danger');
      const remove = button(t('Delete order'), 'btn btn--danger btn--sm', async () => {
        const ok = await confirmDialog({ title: t('Delete order {number}?', { number: order.number }), text: t('Its payment reports are deleted too. This cannot be undone.'), confirm: t('Delete'), danger: true });
        if (!ok) return;
        busy(remove, true, t('Deleting…'));
        try {
          await db.remove('orders', order.id);
          await loadProjects();
          toast(t('Order deleted.'));
          go(`#/p/${project.id}/orders`);
        } catch (err) {
          if (handleFatal(err)) return;
          toast(errorText(err), true);
          busy(remove, false);
        }
      });
      danger.append(make('p', 'section__title', t('Danger zone')), remove);
      parts.push(danger);
    }

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      error.hidden = true;

      const num = number.value.trim().toUpperCase();
      const amount = parseMoney(total.value);
      const pctText = percent.value.trim();
      const pct = pctText === '' ? null : Number(pctText);

      if (!ORDER_RE.test(num)) return showError(error, t('Order number: 3–24 characters, latin letters, digits and dashes.'));
      if (Number.isNaN(amount)) return showError(error, t('Total must be a number like 250 or 99.90.'));
      if (pct !== null && (!Number.isInteger(pct) || pct < 0 || pct > 100)) return showError(error, t('Deposit must be a whole number from 0 to 100.'));

      const row = {
        number: num,
        client: client.value.trim(),
        total: amount,
        deposit_percent: pct,
        stage: stage.value,
        deposit_paid: deposit.box.checked,
        paid: paid.box.checked,
        note: note.value.trim(),
      };

      busy(submit, true);
      try {
        if (isNew) {
          const created = await db.insert('orders', { ...row, project_id: project.id });
          toast(t('Order created. Copy the payment link and send it to the client.'));
          go(`#/p/${project.id}/orders/${created.id}`);
        } else {
          await db.update('orders', order.id, row);
          toast(t('Saved.'));
          render();
        }
      } catch (err) {
        if (handleFatal(err)) return;
        showError(error, err);
        busy(submit, false);
      }
    });

    view.replaceChildren(...parts);
  }

  // ---------- Payment methods ----------

  function countriesSummary(list) {
    if (!list.length) return t('All countries of this page');
    const names = list.slice(0, 3).map(countryName).join(', ');
    return list.length > 3 ? `${names} +${list.length - 3}` : names;
  }

  async function methodsTab(view, alive, project, sub) {
    if (sub === 'new') return methodForm(view, project, null, alive);

    const methods = await db.select('methods', `select=*&project_id=eq.${project.id}&order=position.asc,created_at.asc`);
    if (!alive()) return;

    if (sub) {
      const method = methods.find((item) => item.id === sub);
      if (!method) {
        view.replaceChildren(notice(t('Payment method not found.'), 'notice--error'));
        return;
      }
      return methodForm(view, project, method, alive);
    }

    const parts = [];
    const toolbar = make('div', 'toolbar');
    toolbar.append(
      make('p', 'hint', t('Clients see the methods available for their country, in this order.')),
      make('span', 'toolbar__spacer'),
      link(t('+ New method'), `#/p/${project.id}/methods/new`, 'btn btn--sm')
    );
    parts.push(toolbar);

    if (!project.countries.length) {
      const warn = notice(t('No countries are chosen yet, so clients cannot see any method. '));
      warn.append(link(t('Choose countries'), `#/p/${project.id}/countries`));
      parts.push(warn);
    }

    const list = make('div', 'items');

    async function move(index, delta) {
      const ordered = methods.slice();
      const target = index + delta;
      [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
      const changes = ordered
        .map((item, i) => ({ item, position: i * 10 }))
        .filter(({ item, position }) => item.position !== position);
      try {
        await Promise.all(changes.map(({ item, position }) => db.update('methods', item.id, { position })));
        render();
      } catch (err) {
        if (handleFatal(err)) return;
        toast(errorText(err), true);
      }
    }

    methods.forEach((method, index) => {
      const item = make('div', 'item');
      const head = make('div', 'item__head');
      const title = make('div');
      title.append(make('p', 'item__title', method.title));
      const meta = make('div', 'item__meta');
      meta.append(make('span', '', KINDS[method.kind]), make('span', '', countriesSummary(method.countries)));
      title.append(meta);

      const actions = make('div', 'item__actions');
      if (!method.enabled) actions.append(statusPill(t('Off'), 'muted'));
      const up = button('↑', 'icon-btn', () => move(index, -1));
      const down = button('↓', 'icon-btn', () => move(index, 1));
      up.disabled = index === 0;
      down.disabled = index === methods.length - 1;
      up.setAttribute('aria-label', t('Move up'));
      down.setAttribute('aria-label', t('Move down'));
      actions.append(up, down, link(t('Edit'), `#/p/${project.id}/methods/${method.id}`, 'btn btn--ghost btn--sm'));

      head.append(title, actions);
      item.append(head);
      list.append(item);
    });

    if (methods.length) parts.push(list);
    else {
      const empty = make('div', 'empty');
      empty.append(
        make('p', 'view__title', t('No payment methods yet')),
        make('p', 'hint', t('A method is a way to pay you: card or bank details, a payment link or gift card certificates, with step-by-step instructions.')),
        link(t('Add the first method'), `#/p/${project.id}/methods/new`, 'btn')
      );
      parts.push(empty);
    }

    view.replaceChildren(...parts);
  }

  async function methodForm(view, project, method, alive) {
    const isNew = !method;
    const form = make('form', 'form');
    const error = notice('', 'notice--error');
    const kind = select(Object.entries(KINDS), method ? method.kind : 'card');
    const title = input(method ? method.title : '', { maxLength: 60, placeholder: t('Bank card') });
    const details = input(method ? method.details : '', { maxLength: 500 });
    const steps = textarea(method ? method.steps : '', { rows: 8, maxLength: 4000, placeholder: t('Open your banking app\nSend {amount} to the card above\nWrite {order} in the payment comment') });
    const note = textarea(method ? method.note : '', { rows: 3, maxLength: 1000, placeholder: t('Optional: a short warning or tip shown under the instructions.') });
    const enabled = checkbox(t('Show this method to clients'), method ? method.enabled : true);
    const submit = make('button', 'btn', isNew ? t('Add method') : t('Save'));
    submit.type = 'submit';
    details.classList.add('mono');

    const detailsField = field(t('Details'), details);
    const detailsLabel = detailsField.querySelector('label');
    const detailsHint = make('p', 'hint');
    detailsField.append(detailsHint);

    function updateKind() {
      const texts = {
        card: [t('Card number or bank details'), t('Shown with a Copy button. Digits are copied without spaces.'), '4242 4242 4242 4242'],
        link: [t('Payment link'), t('Must start with https://. The client gets an “Open payment page” button.'), 'https://'],
        cert: [t('Gift card shop link (optional)'), t('If it is an https:// link, the client gets an “Open gift card shop” button. The client then enters certificate codes and amounts.'), 'https://'],
        other: [t('Payment details'), t('Any text the client needs to copy: wallet, account, phone number…'), ''],
      };
      const [label, hint, placeholder] = texts[kind.value];
      detailsLabel.textContent = label;
      detailsHint.textContent = hint;
      details.placeholder = placeholder;
    }
    kind.addEventListener('change', updateKind);
    updateKind();

    // Countries for this method
    const scope = make('div', 'section');
    const allBox = checkbox(t('Available in all countries of this page'), !method || !method.countries.length);
    const pick = make('div', 'pick');
    const chosen = new Set(method ? method.countries : []);
    const available = countries.filter((item) => project.countries.includes(item.code));

    available.forEach((item) => {
      const label = make('label');
      const box = make('input');
      box.type = 'checkbox';
      box.checked = chosen.has(item.code);
      box.addEventListener('change', () => {
        if (box.checked) chosen.add(item.code);
        else chosen.delete(item.code);
      });
      label.append(box, item.name, make('code', '', item.code));
      pick.append(label);
    });

    function updateScope() {
      pick.hidden = allBox.box.checked;
    }
    allBox.box.addEventListener('change', updateScope);
    updateScope();

    scope.append(make('p', 'section__title', t('Countries')), allBox.wrap);
    if (available.length) scope.append(pick);
    else {
      const warn = notice(t('This page has no countries yet. '));
      warn.append(link(t('Choose countries'), `#/p/${project.id}/countries`));
      scope.append(warn);
    }

    const head = make('div', 'grid2');
    head.append(field(t('Type'), kind), field(t('Title'), title, t('Shown on the tab, e.g. “Visa / Mastercard”.')));

    const actions = make('div', 'form__actions');
    actions.append(submit, link(t('Back to methods'), `#/p/${project.id}/methods`, 'btn btn--ghost'));

    form.append(
      head,
      detailsField,
      field(t('Instructions'), steps, t('One step per line. A line starting with “# ” becomes a heading. You can use {order}, {amount}, {total}, {deposit}, {remaining}, {details}.')),
      field(t('Note'), note),
      scope,
      enabled.wrap,
      error,
      actions
    );

    const parts = [form];

    if (!isNew) {
      const danger = make('div', 'section section--danger');
      const remove = button(t('Delete method'), 'btn btn--danger btn--sm', async () => {
        const ok = await confirmDialog({ title: t('Delete “{name}”?', { name: method.title }), text: t('Clients will no longer see it. Reports that used it stay.'), confirm: t('Delete'), danger: true });
        if (!ok) return;
        busy(remove, true, t('Deleting…'));
        try {
          await db.remove('methods', method.id);
          toast(t('Method deleted.'));
          go(`#/p/${project.id}/methods`);
        } catch (err) {
          if (handleFatal(err)) return;
          toast(errorText(err), true);
          busy(remove, false);
        }
      });
      danger.append(make('p', 'section__title', t('Danger zone')), remove);
      parts.push(danger);
    }

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      error.hidden = true;

      const value = details.value.trim();
      if (!title.value.trim()) return showError(error, t('Enter a title.'));
      if (kind.value === 'link' && !/^https:\/\/[^\s<>"']+$/.test(value)) return showError(error, 'A payment link must start with https:// and contain no spaces.');
      if (!allBox.box.checked && !chosen.size) return showError(error, t('Choose at least one country, or make the method available in all countries.'));

      const row = {
        kind: kind.value,
        title: title.value.trim(),
        details: value,
        steps: steps.value.trim(),
        note: note.value.trim(),
        countries: allBox.box.checked ? [] : [...chosen].filter((code) => project.countries.includes(code)).sort(),
        enabled: enabled.box.checked,
      };

      busy(submit, true);
      try {
        if (isNew) {
          const existing = await db.select('methods', `select=position&project_id=eq.${project.id}&order=position.desc&limit=1`);
          row.position = Math.min(existing.length ? existing[0].position + 10 : 0, 10000);
          await db.insert('methods', { ...row, project_id: project.id });
          toast(t('Payment method added.'));
        } else {
          await db.update('methods', method.id, row);
          toast(t('Saved.'));
        }
        if (alive()) go(`#/p/${project.id}/methods`);
      } catch (err) {
        if (handleFatal(err)) return;
        showError(error, err);
        busy(submit, false);
      }
    });

    view.replaceChildren(...parts);
  }

  // ---------- Countries ----------

  function countriesTab(view, alive, project) {
    const chosen = new Set(project.countries);
    const toolbar = make('div', 'toolbar');
    const search = input('', { placeholder: t('Search country'), small: true });
    search.type = 'search';
    const counter = make('span', 'hint mono');
    const pick = make('div', 'pick');
    const save = button(t('Save countries'));
    const boxes = new Map();

    function updateCounter() {
      counter.textContent = t('{count} selected', { count: chosen.size });
    }

    countries.forEach((item) => {
      const label = make('label');
      const box = make('input');
      box.type = 'checkbox';
      box.checked = chosen.has(item.code);
      box.addEventListener('change', () => {
        if (box.checked) chosen.add(item.code);
        else chosen.delete(item.code);
        updateCounter();
      });
      label.append(box, item.name, make('code', '', item.code));
      label.dataset.search = `${item.name} ${item.code}`.toLowerCase();
      boxes.set(item.code, box);
      pick.append(label);
    });

    function visible() {
      return [...pick.children].filter((label) => !label.hidden);
    }

    search.addEventListener('input', () => {
      const query = search.value.trim().toLowerCase();
      [...pick.children].forEach((label) => {
        label.hidden = Boolean(query) && !label.dataset.search.includes(query);
      });
    });

    const all = button(t('Select shown'), 'btn btn--ghost btn--sm', () => {
      visible().forEach((label) => {
        const box = label.querySelector('input');
        box.checked = true;
        chosen.add(label.querySelector('code').textContent);
      });
      updateCounter();
    });
    const none = button(t('Clear shown'), 'btn btn--ghost btn--sm', () => {
      visible().forEach((label) => {
        const box = label.querySelector('input');
        box.checked = false;
        chosen.delete(label.querySelector('code').textContent);
      });
      updateCounter();
    });

    save.addEventListener('click', async () => {
      busy(save, true);
      try {
        const updated = await db.update('projects', project.id, { countries: [...chosen].sort() });
        replaceProject(updated);
        toast(t('Countries saved.'));
        render();
      } catch (err) {
        if (handleFatal(err)) return;
        toast(errorText(err), true);
        busy(save, false);
      }
    });

    toolbar.append(search, all, none, counter);
    const actions = make('div', 'form__actions');
    actions.append(save);
    view.replaceChildren(
      make('p', 'hint', t('Clients choose one of these countries, then see the payment methods you made for it.')),
      toolbar,
      pick,
      actions
    );
    updateCounter();
  }

  // ---------- Reports ----------

  async function reportsTab(view, alive, project, sub) {
    const showAll = sub === 'all';
    const query = `select=*&project_id=eq.${project.id}${showAll ? '' : '&status=eq.new'}&order=created_at.desc&limit=300`;
    const reports = await db.select('reports', query);
    if (!alive()) return;

    const toolbar = make('div', 'tabs');
    [
      ['', t('Waiting for check')],
      ['all', t('All reports')],
    ].forEach(([key, label]) => {
      const tab = button(label, '', () => go(`#/p/${project.id}/reports${key ? `/${key}` : ''}`));
      tab.setAttribute('aria-selected', String((key === 'all') === showAll));
      toolbar.append(tab);
    });

    const parts = [toolbar];
    const phaseNames = { deposit: t('Deposit'), final: t('Final payment'), full: t('Full payment') };
    const statusNames = { new: [t('To check'), 'unpaid'], confirmed: [t('Confirmed'), 'paid'], rejected: [t('Rejected'), 'error'] };

    if (!reports.length) {
      parts.push(notice(showAll ? t('No reports yet.') : t('Nothing to check. When a client presses “I have paid” or sends certificates, it appears here.')));
    }

    const list = make('div', 'items');

    reports.forEach((report) => {
      const item = make('div', `item${report.status === 'new' ? ' item--new' : ''}`);
      const head = make('div', 'item__head');
      const titleBox = make('div');
      const title = make('p', 'item__title');
      title.append(`${phaseNames[report.phase]} · `, link(report.order_number || t('order'), `#/p/${project.id}/orders/${report.order_id}`));
      const meta = make('div', 'item__meta');
      meta.append(
        make('span', '', report.kind === 'certs' ? t('Certificates sent') : t('Client pressed “I have paid”')),
        make('span', '', report.method_title || t('Method deleted')),
        make('span', '', report.country ? countryName(report.country) : '—'),
        make('span', '', fmtDate(report.created_at))
      );
      titleBox.append(title, meta);
      const [statusText, statusKind] = statusNames[report.status];
      head.append(titleBox, statusPill(statusText, statusKind));
      item.append(head);

      const amount = make('p', 'hint');
      amount.append(t('Amount due at that moment: '), make('b', 'mono', formatMoney(report.due, report.currency)));
      item.append(amount);

      if (report.kind === 'certs' && Array.isArray(report.items)) {
        let sum = 0;
        report.items.forEach((cert) => {
          sum += Number(cert.amount) || 0;
          const row = make('div', 'detail__row');
          row.append(make('div', 'detail__value', String(cert.code)), make('div', 'detail__value num', formatMoney(cert.amount, report.currency)), copyButton(String(cert.code)));
          item.append(row);
        });
        item.append(make('p', 'hint mono', t('Total of certificates: {sum}', { sum: formatMoney(sum, report.currency) })));
      }

      if (report.status === 'new') {
        const actions = make('div', 'item__actions');
        const accept = button(t('Confirm payment'), 'btn btn--sm');
        const reject = button(t('Reject'), 'btn btn--ghost btn--sm');

        async function review(ok) {
          const confirmed = await confirmDialog(
            ok
              ? {
                  title: t('Confirm this payment?'),
                  text: report.phase === 'deposit'
                    ? t('The order will be marked “Deposit received” and moved to In progress.')
                    : t('The order will be marked “Fully paid” and Done.'),
                  confirm: t('Confirm payment'),
                }
              : { title: t('Reject this report?'), text: t('The order stays unpaid. Tell the client why.'), confirm: t('Reject'), danger: true }
          );
          if (!confirmed) return;
          busy(ok ? accept : reject, true, t('Saving…'));
          try {
            await rpc('review_report', { p_id: report.id, p_accept: ok });
            await loadProjects();
            toast(ok ? t('Payment confirmed.') : t('Report rejected.'));
            render();
          } catch (err) {
            if (handleFatal(err)) return;
            toast(errorText(err), true);
            busy(ok ? accept : reject, false);
          }
        }

        accept.addEventListener('click', () => review(true));
        reject.addEventListener('click', () => review(false));
        actions.append(accept, reject);
        item.append(actions);
      } else if (report.reviewed_at) {
        item.append(make('p', 'hint', t('Checked {date}', { date: fmtDate(report.reviewed_at) })));
      }

      list.append(item);
    });

    if (reports.length) parts.push(list);
    view.replaceChildren(...parts);
  }

  // ---------- Settings ----------

  function settingsTab(view, alive, project) {
    const form = make('form', 'form');
    const error = notice('', 'notice--error');
    const name = input(project.name, { maxLength: 60 });
    const slug = input(project.slug, { maxLength: 32, autocomplete: 'off' });
    const currency = select([...new Set([project.currency, ...CURRENCIES])].map((code) => [code, code]), project.currency);
    const percent = input(project.deposit_percent, { inputMode: 'numeric', maxLength: 3 });
    const email = input(project.contact_email, { type: 'email', maxLength: 120, placeholder: 'support@example.com' });
    const contactNote = textarea(project.contact_note, { rows: 3, maxLength: 300, placeholder: t('Optional: working hours, Telegram, anything clients should know.') });
    const status = select(
      [
        ['active', t('Active: clients can pay')],
        ['paused', t('Paused: the page shows “payments paused”')],
      ],
      project.status === 'paused' ? 'paused' : 'active'
    );
    const submit = make('button', 'btn', t('Save settings'));
    submit.type = 'submit';
    slug.classList.add('mono');
    slug.addEventListener('input', () => {
      slug.value = slug.value.toLowerCase().replace(/[^a-z0-9-]/g, '');
    });

    const parts = [];
    if (project.status === 'suspended') {
      parts.push(notice(t('FORMIS suspended this payment page, so clients cannot open it. Contact FORMIS to restore it.'), 'notice--error'));
      status.disabled = true;
    }

    const grid = make('div', 'grid2');
    grid.append(field(t('Currency'), currency), field(t('Deposit, %'), percent, t('0 or 100 = everything at once. Orders can override it.')));

    form.append(
      field(t('Name'), name),
      field(t('Address'), slug, t('Changing it breaks links you already sent.')),
      grid,
      field(t('Contact email for clients'), email),
      field(t('Note in the footer'), contactNote),
      field(t('Status'), status),
      error,
      submit
    );
    parts.push(form);

    const danger = make('div', 'section section--danger');
    const remove = button(t('Delete payment page'), 'btn btn--danger btn--sm', async () => {
      const ok = await confirmDialog({
        title: t('Delete “{name}”?', { name: project.name }),
        text: t('All its orders, payment methods and reports are deleted forever. The link stops working.'),
        confirm: t('Delete forever'),
        danger: true,
        typed: project.slug,
      });
      if (!ok) return;
      busy(remove, true, t('Deleting…'));
      try {
        await db.remove('projects', project.id);
        await loadProjects();
        toast(t('Payment page deleted.'));
        go('#/');
      } catch (err) {
        if (handleFatal(err)) return;
        toast(errorText(err), true);
        busy(remove, false);
      }
    });
    danger.append(make('p', 'section__title', t('Danger zone')), make('p', 'hint', t('Deletes the page with all its data.')), remove);
    parts.push(danger);

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      error.hidden = true;
      const pct = Number(percent.value);
      const mail = email.value.trim();

      if (!name.value.trim()) return showError(error, t('Enter a name.'));
      if (!SLUG_RE.test(slug.value) || slug.value.includes('--')) return showError(error, t('Address: 3–32 characters, lowercase latin letters, digits and single dashes.'));
      if (!Number.isInteger(pct) || pct < 0 || pct > 100) return showError(error, t('Deposit must be a whole number from 0 to 100.'));
      if (mail && !EMAIL_RE.test(mail)) return showError(error, t('Contact email is not valid.'));

      if (slug.value !== project.slug) {
        const ok = await confirmDialog({ title: t('Change the address?'), text: t('Old links ({url}) will stop working.', { url: publicUrl(project) }), confirm: t('Change address') });
        if (!ok) return;
      }

      const patch = {
        name: name.value.trim(),
        slug: slug.value,
        currency: currency.value,
        deposit_percent: pct,
        contact_email: mail,
        contact_note: contactNote.value.trim(),
      };
      if (project.status !== 'suspended') patch.status = status.value;

      busy(submit, true);
      try {
        const updated = await db.update('projects', project.id, patch);
        replaceProject(updated);
        toast(t('Settings saved.'));
        render();
      } catch (err) {
        if (handleFatal(err)) return;
        showError(error, err);
        busy(submit, false);
      }
    });

    view.replaceChildren(...parts);
  }

  // =====================================================================
  // FORMIS admin
  // =====================================================================

  async function adminView(board, alive, tab) {
    const titles = { invites: t('Invites'), users: t('Users'), pages: t('All payment pages') };
    const view = make('div', 'view');
    view.append(make('p', 'loading', t('Loading')));
    board.replaceChildren(boardHead(titles[tab]), view);

    if (tab === 'invites') return invitesTab(view, alive);
    if (tab === 'users') return usersTab(view, alive);
    return pagesTab(view, alive);
  }

  function table(headers, rows) {
    const wrap = make('div', 'table-wrap');
    const node = make('table', 'table');
    const thead = make('thead');
    const tr = make('tr');
    headers.forEach((text) => tr.append(make('th', '', text)));
    thead.append(tr);
    const tbody = make('tbody');
    rows.forEach((cells) => {
      const row = make('tr');
      cells.forEach((cell) => {
        const td = make('td');
        if (cell instanceof Node) td.append(cell);
        else td.textContent = cell === null || cell === undefined || cell === '' ? '—' : String(cell);
        row.append(td);
      });
      tbody.append(row);
    });
    node.append(thead, tbody);
    wrap.append(node);
    return wrap;
  }

  async function invitesTab(view, alive) {
    const invites = await rpc('admin_list_invites');
    if (!alive()) return;

    const form = make('form', 'form');
    const error = notice('', 'notice--error');
    const email = input('', { type: 'email', maxLength: 200, placeholder: t('Optional: only this email can use it') });
    const note = input('', { maxLength: 200, placeholder: t('Who is it for?') });
    const days = select(
      [
        ['7', t('7 days')],
        ['14', t('14 days')],
        ['30', t('30 days')],
        ['90', t('90 days')],
      ],
      '14'
    );
    const submit = make('button', 'btn', t('Create invite'));
    const result = make('div');
    submit.type = 'submit';

    const grid = make('div', 'grid2');
    grid.append(field(t('Email'), email), field(t('Valid for'), days));
    form.append(grid, field(t('Note'), note), error, submit);

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      error.hidden = true;
      const mail = email.value.trim().toLowerCase();
      if (mail && !EMAIL_RE.test(mail)) return showError(error, t('Email is not valid.'));
      busy(submit, true, t('Creating…'));
      try {
        const invite = await rpc('admin_create_invite', { p_email: mail || null, p_note: note.value.trim(), p_days: Number(days.value) });
        const url = `${window.location.origin}/int/?invite=${encodeURIComponent(invite.code)}`;
        const box = make('div', 'code-box');
        const codeRow = make('div', 'detail__row');
        codeRow.append(make('div', 'detail__value', invite.code), copyButton(invite.code));
        const linkRow = make('div', 'detail__row');
        linkRow.append(make('div', 'detail__value', url), copyButton(url));
        box.append(
          make('p', 'section__title', t('Invite created')),
          make('p', 'hint', invite.email
            ? t('Save it now: the code is shown only once. Valid until {date} for {email}.', { date: fmtDate(invite.expiresAt), email: invite.email })
            : t('Save it now: the code is shown only once. Valid until {date} for any email.', { date: fmtDate(invite.expiresAt) })),
          make('p', 'label', t('Code')),
          codeRow,
          make('p', 'label', t('Sign-up link')),
          linkRow,
          button(t('Done'), 'btn btn--ghost btn--sm', render)
        );
        result.replaceChildren(box);
        form.hidden = true;
      } catch (err) {
        if (handleFatal(err)) return;
        showError(error, err);
        busy(submit, false);
      }
    });

    const now = Date.now();
    const rows = invites.map((invite) => {
      let status;
      if (invite.usedAt) {
        status = make('div');
        status.append(statusPill(t('Used'), 'paid'), make('div', 'hint mono', invite.usedEmail || ''));
      }
      else if (invite.revokedAt) status = statusPill(t('Revoked'), 'muted');
      else if (new Date(invite.expiresAt).getTime() < now) status = statusPill(t('Expired'), 'muted');
      else status = statusPill(t('Active until {date}', { date: fmtDate(invite.expiresAt).split(',')[0] }), 'unpaid');

      let action = '';
      if (!invite.usedAt && !invite.revokedAt && new Date(invite.expiresAt).getTime() >= now) {
        action = button(t('Revoke'), 'btn btn--ghost btn--sm', async () => {
          const ok = await confirmDialog({ title: t('Revoke this invite?'), text: t('Nobody will be able to sign up with it.'), confirm: t('Revoke'), danger: true });
          if (!ok) return;
          try {
            await rpc('admin_revoke_invite', { p_id: invite.id });
            toast(t('Invite revoked.'));
            render();
          } catch (err) {
            if (!handleFatal(err)) toast(errorText(err), true);
          }
        });
      }

      const code = make('span', 'mono', `FPI-…-${invite.hint}`);
      return [code, invite.email || t('Any email'), invite.note, fmtDate(invite.createdAt), status, action];
    });

    const parts = [make('p', 'view__title', t('New invite')), form, result, make('p', 'view__title', t('All invites'))];
    parts.push(rows.length ? table([t('Code'), t('Email'), t('Note'), t('Created'), t('Status'), ''], rows) : notice(t('No invites yet.')));
    view.replaceChildren(...parts);
  }

  async function usersTab(view, alive) {
    const users = await rpc('admin_list_users');
    if (!alive()) return;

    const rows = users.map((user) => {
      let action = '';
      if (user.role !== 'admin') {
        action = button(user.blocked ? t('Unblock') : t('Block'), user.blocked ? 'btn btn--ghost btn--sm' : 'btn btn--danger btn--sm', async () => {
          const ok = await confirmDialog(
            user.blocked
              ? { title: t('Unblock {email}?', { email: user.email }), text: t('Their payment pages work again.'), confirm: t('Unblock') }
              : { title: t('Block {email}?', { email: user.email }), text: t('They cannot sign in to the panel, and all their payment pages go offline at once.'), confirm: t('Block'), danger: true }
          );
          if (!ok) return;
          try {
            await rpc('admin_set_blocked', { p_user: user.id, p_blocked: !user.blocked });
            toast(user.blocked ? t('User unblocked.') : t('User blocked.'));
            render();
          } catch (err) {
            if (!handleFatal(err)) toast(errorText(err), true);
          }
        });
      }
      const status = user.blocked ? statusPill(t('Blocked'), 'error') : statusPill(t('Active'), 'paid');
      return [user.email, user.role === 'admin' ? t('Admin') : t('Owner'), user.projects, fmtDate(user.createdAt), status, action];
    });

    view.replaceChildren(rows.length ? table([t('Email'), t('Role'), t('Pages'), t('Joined'), t('Status'), ''], rows) : notice(t('No users yet.')));
  }

  async function pagesTab(view, alive) {
    const pages = await rpc('admin_list_projects');
    if (!alive()) return;

    const rows = pages.map((page) => {
      const url = `${window.location.origin}/int/p/${page.slug}`;
      const nameCell = make('div');
      nameCell.append(make('div', '', page.name), externalLink(`/int/p/${page.slug}`, url, 'mono muted'));
      const suspended = page.status === 'suspended';
      const action = button(suspended ? t('Restore') : t('Suspend'), suspended ? 'btn btn--ghost btn--sm' : 'btn btn--danger btn--sm', async () => {
        const ok = await confirmDialog(
          suspended
            ? { title: t('Restore “{name}”?', { name: page.name }), text: t('The page goes back online.'), confirm: t('Restore') }
            : { title: t('Suspend “{name}”?', { name: page.name }), text: t('Clients cannot open the page. The owner cannot turn it back on.'), confirm: t('Suspend'), danger: true }
        );
        if (!ok) return;
        try {
          await rpc('admin_set_project_status', { p_project: page.id, p_status: suspended ? 'active' : 'suspended' });
          toast(suspended ? t('Page restored.') : t('Page suspended.'));
          await loadProjects();
          render();
        } catch (err) {
          if (!handleFatal(err)) toast(errorText(err), true);
        }
      });
      const statusKinds = { active: 'paid', paused: 'unpaid', suspended: 'error' };
      const statusNames = { active: t('Active'), paused: t('Paused'), suspended: t('Suspended') };
      const owner = page.ownerBlocked ? t('{email} (blocked)', { email: page.ownerEmail }) : page.ownerEmail;
      return [nameCell, owner, page.methods, page.orders, statusPill(statusNames[page.status] || page.status, statusKinds[page.status]), action];
    });

    view.replaceChildren(
      make('p', 'hint', t('Check new pages for scams: payment details that look like someone else’s brand, fake shops, etc. Suspending takes a page offline immediately.')),
      rows.length ? table([t('Page'), t('Owner'), t('Methods'), t('Orders'), t('Status'), ''], rows) : notice(t('No payment pages yet.'))
    );
  }

  // =====================================================================
  // Start
  // =====================================================================

  const logo = document.getElementById('brand-logo');
  function useBrandText() {
    const text = make('span', 'brand__text brand__text--sm', 'FORMIS Pay');
    const tag = make('span', 'brand__tag', 'Int.');
    logo.replaceWith(text, tag);
  }
  if (logo) {
    if (logo.complete && logo.naturalWidth === 0) useBrandText();
    else logo.addEventListener('error', useBrandText, { once: true });
  }

  // Header: account + language switch, always on the right.
  let topRight = document.getElementById('top-right');
  if (!topRight) {
    topRight = make('div', 'top__right');
    topRight.id = 'top-right';
    who.replaceWith(topRight);
    topRight.append(who);
  }
  topRight.append(F.langSwitch());

  async function boot() {
    const problem = F.configProblem();
    if (problem) return renderFatal(problem);

    auth.load();
    const fromLink = auth.fromHash();

    if (fromLink && fromLink.error) return renderAuth('login', { error: t('The link did not work: {error}', { error: fromLink.error }) });
    if (fromLink && fromLink.type === 'recovery') return renderAuth('reset');

    if (!auth.session) {
      const hasInvite = new URLSearchParams(window.location.search).has('invite');
      return renderAuth(hasInvite ? 'signup' : 'login');
    }

    try {
      await enterApp(fromLink && fromLink.type === 'signup' ? t('Email confirmed. Welcome to FORMIS Pay Int.!') : '');
    } catch (err) {
      if (handleFatal(err)) return;
      renderAuth('login', { error: errorText(err) });
    }
  }

  boot();
})();
