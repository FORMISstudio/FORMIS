// FORMIS Pay Int. — public payment page of one project: /int/p/<slug>
(() => {
  'use strict';

  const { make, button, safeUrl, copyButton, countries, countryName, formatMoney, rpc, config, t, langSwitch } = window.FPI;

  const panel = document.getElementById('panel');
  const summary = document.getElementById('summary');
  const foot = document.getElementById('foot');
  const brand = document.getElementById('brand');
  const stepNodes = document.querySelectorAll('#steps li');

  const pathSlug = (window.location.pathname.match(/^\/int\/p\/([a-z0-9-]{3,32})\/?$/) || [])[1];
  const querySlug = new URLSearchParams(window.location.search).get('s');
  const slug = String(pathSlug || querySlug || '').toLowerCase();

  const state = {
    project: null,
    id: '',
    order: null,
    plan: null,
    country: null,
    methods: [],
    method: null,
    chosen: new Set(),
  };

  class UserError extends Error {}

  const errorTexts = {
    rate_limited: t('Too many attempts. Please wait a few minutes and try again.'),
    order: t('Order not found. Check the number and try again.'),
    project: t('This payment page is not available.'),
    paused: t('Payments on this page are paused. Please contact the seller.'),
    country: t('Payments from this country are not available. Please contact the seller.'),
    method: t('This payment method is no longer available. Please reload the page.'),
    phase: t('This order has nothing to pay right now. Please reload the page.'),
    pending: t('You have already sent several reports. Please wait until the seller checks them.'),
    items: t('Check the certificate codes and amounts.'),
    amount: t('The certificates do not cover the amount due.'),
  };

  function fail(code, fallback) {
    return new UserError(errorTexts[code] || fallback || t('Something went wrong. Please try again later.'));
  }

  function friendly(error, fallback) {
    if (error instanceof UserError) return error.message;
    if (error && error.code === 'network') return error.message;
    return fallback;
  }

  function setStep(number) {
    stepNodes.forEach((node, index) => {
      node.classList.toggle('is-active', index + 1 === number);
      node.classList.toggle('is-done', index + 1 < number);
    });
  }

  function showPanel(step, label, title, body) {
    const head = make('div', 'panel__head');
    head.append(make('p', 'label', label), make('h1', 'panel__title', title));
    panel.replaceChildren(head, body);
    setStep(step);
  }

  function noticeNode(text, kind = '') {
    const node = make('p', `notice ${kind}`.trim(), text);
    node.hidden = !text;
    return node;
  }

  function money(value) {
    return formatMoney(value, state.plan ? state.plan.currency : state.project.currency);
  }

  // ---------- Header & footer ----------

  function renderChrome() {
    const project = state.project;
    brand.textContent = project ? project.name : t('Payment');
    document.title = project ? t('{name} — Payment', { name: project.name }) : t('Payment — FORMIS Pay');

    const parts = [];
    const line = make('p', 'foot__line');

    if (project) {
      line.append(t('This payment page belongs to {name}. FORMIS does not receive or hold payments.', { name: project.name }));
      if (project.contactEmail) {
        const mail = make('a', '', project.contactEmail);
        mail.href = `mailto:${project.contactEmail}`;
        line.append(` ${t('Questions:')} `, mail);
      }
      parts.push(line);
      if (project.contactNote) parts.push(make('p', 'foot__line', project.contactNote));
    } else {
      line.append(t('FORMIS Pay shows payment instructions for your order.'));
      parts.push(line);
    }

    const abuse = make('p', 'foot__line foot__abuse');
    const report = make('a', '', t('Report this page'));
    const subject = `FORMIS Pay Int. abuse report: ${slug || 'unknown page'}`;
    report.href = `mailto:${config.abuseEmail || 'formisworkk@gmail.com'}?subject=${encodeURIComponent(subject)}`;
    abuse.append(report);
    parts.push(abuse);

    foot.replaceChildren(...parts);
  }

  // ---------- Summary ----------

  function summaryRow(label, value, className) {
    const row = make('div', 'summary__row');
    const detail = make('dd', className);
    if (value instanceof Node) detail.append(value);
    else detail.textContent = value;
    row.append(make('dt', 'label', label), detail);
    return row;
  }

  function statusLabel(plan) {
    switch (plan.phase) {
      case 'paid':
        return [t('Paid'), true];
      case 'cancelled':
        return [t('Cancelled'), false];
      case 'unpriced':
        return [t('Price not set yet'), false];
      case 'wait':
        return [t('Deposit paid'), true];
      case 'final':
        return [t('Awaiting final payment'), false];
      case 'full':
        return [t('Awaiting payment'), false];
      default:
        return [t('Awaiting deposit'), false];
    }
  }

  function renderSummary() {
    const plan = state.plan;
    if (!state.order || !plan) {
      summary.replaceChildren();
      return;
    }

    const list = make('dl');
    const [label, done] = statusLabel(plan);
    const status = make('span', `status ${done ? 'status--paid' : 'status--unpaid'}`, label);

    list.append(summaryRow(t('Order'), state.id), summaryRow(t('Client'), state.order.client || '—'));

    if (plan.total !== null && plan.total !== undefined) {
      list.append(summaryRow(t('Total'), money(plan.total), 'summary__amount'));
      if (plan.percent < 100) {
        list.append(summaryRow(t('Deposit ({percent}%)', { percent: plan.percent }), money(plan.deposit)), summaryRow(t('Remaining'), money(plan.remaining)));
      }
    }

    list.append(summaryRow(t('Status'), status));
    summary.replaceChildren(list);
  }

  // ---------- Step 1: order ----------

  function renderOrderStep(errorText = '') {
    const form = make('form', 'panel__body');
    const field = make('div', 'field');
    const label = make('label', 'label', t('Order number'));
    const input = make('input', 'input');
    const error = noticeNode(errorText, 'notice--error');
    const submit = make('button', 'btn', t('Continue'));

    input.id = 'order-input';
    label.htmlFor = input.id;
    input.type = 'text';
    input.value = state.id;
    input.placeholder = 'ABC123';
    input.autocomplete = 'off';
    input.autocapitalize = 'characters';
    input.spellcheck = false;
    input.maxLength = 24;
    submit.type = 'submit';

    field.append(label, input);
    form.append(make('p', 'hint', t('Enter the order number you received from {name}.', { name: state.project.name })), field, error, submit);

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const id = input.value.trim().toUpperCase();

      if (!/^[A-Z0-9][A-Z0-9-]{2,23}$/.test(id)) {
        error.textContent = t('Enter a valid order number (letters, digits and dashes).');
        error.hidden = false;
        return;
      }

      error.hidden = true;
      submit.disabled = true;
      submit.textContent = t('Checking…');

      try {
        await loadOrder(id);
      } catch (err) {
        error.textContent = friendly(err, t('Could not load the order. Please try again later.'));
        error.hidden = false;
        submit.disabled = false;
        submit.textContent = t('Continue');
      }
    });

    state.order = null;
    state.plan = null;
    renderSummary();
    showPanel(1, t('Step 1 of 4'), t('Enter your order number'), form);
    input.focus({ preventScroll: true });
  }

  async function loadOrder(id) {
    const data = await rpc('pay_order', { p_slug: slug, p_number: id }, { anon: true });
    if (!data || !data.found) throw fail(data && data.error, errorTexts.order);

    Object.assign(state, { id: data.number, order: data, plan: data.plan, country: null, methods: [], method: null });
    state.chosen.clear();
    renderSummary();

    const phase = data.plan.phase;
    if (['paid', 'cancelled', 'unpriced', 'wait'].includes(phase)) return renderDone(phase);

    if (data.country) {
      state.country = { code: data.country, name: countryName(data.country) };
      const opened = await loadMethods(true).catch(() => false);
      if (opened) return;
    }

    const list = projectCountries();
    if (list.length === 1) state.country = list[0];
    renderCountryStep();
  }

  // ---------- Step 2: country ----------

  function projectCountries() {
    const allowed = new Set(state.project.countries || []);
    return countries.filter((item) => allowed.has(item.code));
  }

  function renderCountryStep(errorText = '') {
    const body = make('div', 'panel__body');
    const search = make('input', 'input');
    const list = make('div', 'countries');
    const error = noticeNode(errorText, 'notice--error');
    const actions = make('div', 'actions');
    const next = button(t('Continue'));
    const back = button(t('Change order'), 'btn btn--ghost', () => renderOrderStep());
    const available = projectCountries();

    search.type = 'search';
    search.placeholder = t('Search country');
    search.autocomplete = 'off';
    search.setAttribute('aria-label', t('Search country'));
    next.disabled = !state.country;

    function draw() {
      const query = search.value.trim().toLowerCase();
      const found = available.filter((item) => item.name.toLowerCase().includes(query) || item.code.toLowerCase() === query);

      list.replaceChildren(
        ...found.map((item) => {
          const option = button('', '');
          option.setAttribute('aria-pressed', String(Boolean(state.country && state.country.code === item.code)));
          option.append(item.name, make('code', '', item.code));
          option.addEventListener('click', () => {
            state.country = item;
            next.disabled = false;
            draw();
          });
          return option;
        })
      );

      if (!found.length) list.replaceChildren(make('p', 'notice', available.length ? t('No countries found.') : t('No countries are set up yet. Please contact the seller.')));
    }

    search.addEventListener('input', draw);

    next.addEventListener('click', async () => {
      error.hidden = true;
      next.disabled = true;
      next.textContent = t('Loading…');
      try {
        await loadMethods();
      } catch (err) {
        renderCountryStep(friendly(err, t('Could not load payment methods. Please try again later.')));
      }
    });

    actions.append(next, back);
    if (available.length > 8) body.append(search);
    body.append(list, error, actions);
    showPanel(2, t('Step 2 of 4'), t('Where are you paying from?'), body);
    draw();
  }

  async function loadMethods(auto = false) {
    const code = state.country ? state.country.code : '';
    const data = await rpc('pay_methods', { p_slug: slug, p_number: state.id, p_country: code }, { anon: true });

    if (!data || !data.found) throw fail(data && data.error, t('Order not found. Please start again.'));
    if (data.error) throw fail(data.error);
    if (auto && !data.country) return false;

    state.plan = data.plan;
    renderSummary();

    const phase = data.plan.phase;
    if (['paid', 'cancelled', 'unpriced', 'wait'].includes(phase)) {
      renderDone(phase);
      return true;
    }

    if (!Array.isArray(data.methods) || !data.methods.length) {
      if (auto) return false;
      throw new UserError(t('No payment method is set up for this country yet. Please contact the seller.'));
    }

    state.country = { code: data.country, name: countryName(data.country) };
    state.methods = data.methods;
    state.method = data.methods[0];
    renderPaymentStep();
    return true;
  }

  // ---------- Step 3: payment ----------

  function fill(text) {
    const plan = state.plan;
    return String(text)
      .replace(/\{order\}/g, state.id)
      .replace(/\{amount\}|\{due\}/g, money(plan.due))
      .replace(/\{total\}/g, money(plan.total))
      .replace(/\{deposit\}/g, money(plan.deposit))
      .replace(/\{remaining\}/g, money(plan.remaining))
      .replace(/\{details\}/g, state.method.details || '');
  }

  function detailBlock(label, value) {
    const wrap = make('div', 'detail');
    const row = make('div', 'detail__row');
    const copyValue = /^[\d\s]+$/.test(value) ? value.replace(/\s+/g, '') : value;
    row.append(make('div', 'detail__value', value), copyButton(copyValue));
    wrap.append(make('p', 'label', label), row);
    return wrap;
  }

  function renderSteps(text) {
    const groups = [{ title: '', items: [] }];
    String(text)
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean)
      .forEach((line) => {
        if (line.startsWith('# ')) groups.push({ title: line.slice(2), items: [] });
        else groups[groups.length - 1].items.push(line);
      });

    const wrap = make('div', 'guide');
    groups
      .filter((group) => group.items.length)
      .forEach((group) => {
        const list = make('ol', 'instructions');
        group.items.forEach((line) => list.append(make('li', '', fill(line))));
        if (group.title) wrap.append(make('h2', 'instructions__title', fill(group.title)));
        wrap.append(list);
      });
    return wrap;
  }

  function rememberChoice() {
    const key = `${state.method.id}:${state.country.code}`;
    if (state.chosen.has(key)) return;
    state.chosen.add(key);
    rpc('pay_choose', { p_slug: slug, p_number: state.id, p_method: state.method.id, p_country: state.country.code }, { anon: true }).catch(() => {
      state.chosen.delete(key);
    });
  }

  async function sendReport(items) {
    const data = await rpc(
      'pay_report',
      { p_slug: slug, p_number: state.id, p_method: state.method.id, p_country: state.country.code, p_items: items },
      { anon: true }
    );
    if (!data || !data.ok) throw fail(data && data.error);
  }

  function createCertForm() {
    const plan = state.plan;
    const form = make('form', 'field');
    const rows = make('div', 'certs');
    const total = make('p', 'hint');
    const error = noticeNode('', 'notice--error');
    const add = button(t('Add another certificate'), 'btn btn--ghost');
    const submit = make('button', 'btn', t('Send certificates'));
    submit.type = 'submit';

    function entries() {
      return [...rows.children].map((row) => ({
        code: row.children[0].value.trim(),
        amount: Math.round((parseFloat(row.children[1].value.replace(',', '.')) || 0) * 100) / 100,
      }));
    }

    function update() {
      const items = entries();
      const sum = Math.round(items.reduce((value, item) => value + item.amount, 0) * 100) / 100;
      total.textContent = t('Entered: {sum} of {due}', { sum: money(sum), due: money(plan.due) });
      submit.disabled = sum < plan.due || items.some((item) => !item.code || item.amount <= 0);
      add.disabled = rows.children.length >= 10;
    }

    function addRow() {
      if (rows.children.length >= 10) return;
      const row = make('div', 'certs__row');
      const code = make('input', 'input');
      const amount = make('input', 'input certs__amount');
      const remove = button('×', 'certs__remove');

      code.placeholder = t('Certificate code');
      code.maxLength = 200;
      code.autocomplete = 'off';
      code.spellcheck = false;
      code.setAttribute('aria-label', t('Certificate code'));
      amount.placeholder = plan.currency;
      amount.inputMode = 'decimal';
      amount.maxLength = 12;
      amount.setAttribute('aria-label', t('Certificate amount'));
      remove.setAttribute('aria-label', t('Remove certificate'));

      remove.addEventListener('click', () => {
        if (rows.children.length > 1) row.remove();
        update();
      });

      row.append(code, amount, remove);
      row.addEventListener('input', update);
      rows.append(row);
      update();
    }

    add.addEventListener('click', addRow);
    form.append(make('p', 'label', t('Certificates (code and amount)')), rows, total, add, error, submit);
    addRow();

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      error.hidden = true;
      submit.disabled = true;
      submit.textContent = t('Sending…');
      try {
        await sendReport(entries());
        renderDone('cert');
      } catch (err) {
        error.textContent = friendly(err, t('Could not send the certificates. Please try again later.'));
        error.hidden = false;
        submit.textContent = t('Send certificates');
        update();
      }
    });

    return form;
  }

  function createPaidButton() {
    const wrap = make('div', 'field');
    const error = noticeNode('', 'notice--error');
    const paid = button(t('I have paid'));
    wrap.append(paid, error);

    paid.addEventListener('click', async () => {
      error.hidden = true;
      paid.disabled = true;
      paid.textContent = t('Sending…');
      try {
        await sendReport([]);
        renderDone('reported');
      } catch (err) {
        error.textContent = friendly(err, t('Could not send. Please try again later.'));
        error.hidden = false;
        paid.disabled = false;
        paid.textContent = t('I have paid');
      }
    });

    return wrap;
  }

  function renderPaymentStep() {
    const method = state.method;
    const plan = state.plan;
    const body = make('div', 'panel__body');
    const url = safeUrl(method.details);

    if (state.methods.length > 1) {
      const tabs = make('div', 'tabs');
      tabs.setAttribute('role', 'tablist');
      state.methods.forEach((item) => {
        const tab = button(item.title, '', () => {
          state.method = item;
          renderPaymentStep();
        });
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(item === method));
        tabs.append(tab);
      });
      body.append(tabs);
    }

    const dueLabel = plan.phase === 'deposit' ? t('Deposit to pay ({percent}%)', { percent: plan.percent }) : plan.phase === 'final' ? t('Remaining balance to pay') : t('Amount to pay');
    body.append(detailBlock(dueLabel, money(plan.due)), detailBlock(t('Payment reference (order number)'), state.id));

    if (url) {
      const link = make('a', 'btn', method.kind === 'cert' ? t('Open gift card shop') : t('Open payment page'));
      link.href = url.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      body.append(link);
    } else if (method.details) {
      body.append(detailBlock(method.kind === 'card' ? t('Card number / account') : t('Payment details'), method.details));
    }

    if (method.steps) body.append(renderSteps(method.steps));
    if (method.note) body.append(noticeNode(fill(method.note)));
    if (plan.phase === 'deposit') body.append(noticeNode(t('The deposit confirms your order. The remaining amount is paid when the work is done.')));

    body.append(method.kind === 'cert' ? createCertForm() : createPaidButton());

    if (projectCountries().length > 1) body.append(button(t('Change country'), 'btn btn--ghost', () => renderCountryStep()));

    const phaseName = plan.phase === 'deposit' ? t('Deposit') : plan.phase === 'final' ? t('Final payment') : t('Payment');
    showPanel(3, `${t('Step 3 of 4')} · ${phaseName}`, method.title || t('Payment'), body);
    rememberChoice();
  }

  // ---------- Step 4: done ----------

  function renderDone(kind) {
    const final = state.plan && ['final', 'full'].includes(state.plan.phase);
    const texts = {
      paid: [t('This order is paid'), t('Thank you! Nothing else is needed for this order.')],
      wait: [t('Deposit received'), t('Thank you! Your order is in progress. The remaining payment opens here when the order is done.')],
      cancelled: [t('Order cancelled'), t('This order was cancelled. Please contact the seller if you think this is a mistake.')],
      unpriced: [t('Price not set yet'), t('The seller has not set the price for this order yet. Please check back later or contact the seller.')],
      reported: [t('Payment reported'), final ? t('Thank you! The seller will check the payment and confirm it.') : t('Thank you! The seller will check the deposit. Work starts after it is confirmed.')],
      cert: [t('Certificates sent'), t('Thank you! The seller will check your certificates and confirm the payment.')],
    };
    const [title, text] = texts[kind] || texts.reported;
    const body = make('div', 'panel__body');
    const actions = make('div', 'actions');
    const again = button(t('Check another order'), 'btn btn--ghost', () => {
      state.id = '';
      renderOrderStep();
    });
    const noticeKind = kind === 'cancelled' ? 'notice--error' : kind === 'unpriced' ? '' : 'notice--ok';

    actions.append(again);
    body.append(noticeNode(text, noticeKind), actions);
    showPanel(4, t('Step 4 of 4'), title, body);
  }

  // ---------- Start ----------

  function renderBlocked(title, text) {
    const body = make('div', 'panel__body');
    body.append(noticeNode(text, 'notice--error'));
    showPanel(1, 'FORMIS Pay', title, body);
  }

  // Static texts from the HTML and the language switch.
  function translateStatic() {
    document.querySelectorAll('#steps b').forEach((node) => {
      node.textContent = t(node.textContent);
    });
    const by = document.querySelector('.badge__by');
    if (by) by.textContent = t('Powered by');
    const loading = panel.querySelector('.label');
    if (loading) loading.textContent = t('Loading');
    const badge = document.querySelector('.top .badge');
    if (badge) {
      const right = make('div', 'top__right');
      badge.replaceWith(right);
      right.append(langSwitch(), badge);
    }
    document.body.append(window.FPI.formisBadge('fbadge--float'));
  }

  async function start() {
    translateStatic();
    renderChrome();

    const problem = window.FPI.configProblem();
    if (problem) return renderBlocked(t('Not configured'), problem);
    if (!/^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/.test(slug)) return renderBlocked(t('Page not found'), t('This payment page does not exist. Check the link you received.'));

    let project;
    try {
      project = await rpc('pay_project', { p_slug: slug }, { anon: true });
    } catch (err) {
      return renderBlocked(t('Unavailable'), friendly(err, t('Could not load this payment page. Please try again later.')));
    }

    if (!project || project.error) return renderBlocked(t('Unavailable'), errorTexts[project && project.error] || t('Could not load this payment page.'));
    if (!project.found) return renderBlocked(t('Page not found'), t('This payment page does not exist or was disabled. Check the link you received.'));

    state.project = project;
    renderChrome();

    if (project.paused) return renderBlocked(t('Payments paused'), errorTexts.paused);

    const linked = new URLSearchParams(window.location.search).get('order');
    if (linked) {
      state.id = linked.trim().toUpperCase().slice(0, 24);
      loadOrder(state.id).catch((err) => renderOrderStep(friendly(err, t('Could not load the order. Please try again later.'))));
    } else {
      renderOrderStep();
    }
  }

  start();
})();
