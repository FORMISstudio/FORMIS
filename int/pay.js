// FORMIS Pay Int. — public payment page of one project: /int/p/<slug>
(() => {
  'use strict';

  const { make, button, safeUrl, countries, countryName, formatMoney, rpc, config, t, merchantProfile } = window.FPI;
  const { showPanel, noticeNode, summaryRow, paymentForm, support, orderForm, countryForm } = window.Checkout;

  const summary = document.getElementById('summary');
  const foot = document.getElementById('foot');
  const brand = document.getElementById('brand');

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

  function money(value) {
    return formatMoney(value, state.plan ? state.plan.currency : state.project.currency);
  }

  // ---------- Header & footer ----------

  function renderChrome() {
    const project = state.project;
    const seller = project?.organization || project?.name;
    if (project) merchantProfile(project, brand, document.getElementById('merchant'));
    else brand.textContent = 'FORMIS Pay';
    document.title = project ? t('{name} — Payment', { name: project.name }) : t('Payment — FORMIS Pay');

    const parts = [];
    const line = make('p', 'foot__line');

    if (project) {
      if (project.contactEmail) parts.push(support(project.contactEmail, project.contactEmail));
      if (project.contactNote) parts.push(make('p', 'foot__line', project.contactNote));
      line.append(t('This payment page belongs to {name}. FORMIS does not receive or hold payments.', { name: seller }));
      parts.push(line);
    } else {
      line.append(t('FORMIS Pay shows payment instructions for your order.'));
      parts.push(line);
    }

    const abuse = make('p', 'foot__line foot__abuse');
    const report = make('a', '', t('Report this page'));
    const subject = `FORMIS Pay Int. abuse report: ${slug || 'unknown page'}`;
    report.href = `mailto:${config.abuseEmail || 'formisworkk@gmail.com'}?subject=${encodeURIComponent(subject)}`;
    abuse.append(window.FPI.formisBadge(), report);
    parts.push(abuse);

    foot.replaceChildren(...parts);
  }

  // ---------- Summary ----------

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

  function renderSummary(reported = false) {
    const plan = state.plan;
    if (!state.order || !plan) {
      summary.replaceChildren();
      return;
    }

    const list = make('dl');
    const [label, done] = reported ? [t('Awaiting review'), false] : statusLabel(plan);
    const status = make('span', `status ${done ? 'status--paid' : 'status--unpaid'}`, label);

    list.append(summaryRow(t('Order'), state.id), summaryRow(t('Client'), state.order.client || '—'));
    if (state.order.description) list.append(summaryRow(t('Order description'), state.order.description, 'order-api__description'));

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
    state.order = null;
    state.plan = null;
    orderForm({ id: state.id, errorText, seller: state.project.organization || state.project.name, lookup: loadOrder, friendly });
  }

  async function loadOrder(id) {
    const data = await rpc('pay_order', { p_slug: slug, p_number: id }, { anon: true });
    if (!data || !data.found) throw fail(data && data.error, errorTexts.order);

    Object.assign(state, { id: data.number, order: data, plan: data.plan, country: null, methods: [], method: null });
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

  function renderCountryStep() {
    countryForm({ state, available: projectCountries(), back: renderOrderStep, loadMethods, friendly });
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

  function renderPaymentStep() {
    const { id, method, country } = state;
    const selection = { p_slug: slug, p_number: id, p_method: method.id, p_country: country.code };
    paymentForm({
      state, slug, kind: method.kind, url: safeUrl(method.details), cardLabel: t('Card number / account'),
      depositNote: t('The deposit confirms your order. The remaining amount is paid when the work is done.'),
      onChoice: renderPaymentStep, onBack: projectCountries().length > 1 ? renderCountryStep : null,
      onDone: renderDone, friendly, limit: 10,
      async saveChoice() {
        const data = await rpc('pay_choose', selection, { anon: true });
        if (!data?.ok) throw fail(data?.error);
      },
      async report() {
        const data = await rpc('pay_report', { ...selection, p_items: [] }, { anon: true });
        if (!data?.ok) throw fail(data?.error);
      }
    });
  }

  // ---------- Step 4: done ----------

  function renderDone(kind) {
    if (kind === 'reported' || kind === 'cert') renderSummary(true);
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
    showPanel(4, title, body);
  }

  // ---------- Start ----------

  function renderBlocked(title, text) {
    const body = make('div', 'panel__body');
    body.append(noticeNode(text, 'notice--error'));
    showPanel(0, title, body);
  }

  async function start() {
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
