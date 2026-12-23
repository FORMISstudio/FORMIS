'use strict';

const { get, post, maskClient } = window.FormisStudio;

const { make, t, countries, icon, formatMoney, safeUrl } = window.PayUI;
const { showPanel, noticeNode, summaryRow, paymentForm, support, orderForm, countryForm } = window.Checkout;
const summary = document.getElementById('summary');
const state = { id: '', order: null, country: null, plan: null, methods: [], method: null };

class UserError extends Error {}

function friendly(error, fallback) {
  return error instanceof UserError ? t(error.message) : t(fallback);
}

function renderSummary(reported = false) {
  const order = state.order;
  const plan = state.plan;
  const list = make('dl');

  if (!order) {
    summary.replaceChildren();
    return;
  }

  const paid = order.paid || plan?.phase === 'paid';
  const cancelled = /^cancelled$/i.test(order.stage);
  const done = paid || (!cancelled && order.depositPaid && plan?.phase !== 'final');
  let label = done ? (paid ? t('Paid') : t('Deposit paid')) : t('Awaiting deposit');
  if (reported) label = t('Awaiting review');
  else if (cancelled) label = t('Cancelled');
  else if (plan?.phase === 'final') label = t('Awaiting final payment');
  const status = make('span', `status ${done ? 'status--paid' : 'status--unpaid'}`, label);

  list.append(summaryRow(t('Order'), state.id), summaryRow(t('Client'), maskClient(order.username)));

  if (plan?.total) {
    list.append(
      summaryRow(t(plan.promoDiscount ? 'Total after discount' : 'Total'), formatMoney(plan.total, plan.currency), 'summary__amount'),
      summaryRow(plan.percent == null ? t('Deposit') : t('Deposit ({percent}%)', { percent: plan.percent }), formatMoney(plan.deposit, plan.currency)),
      summaryRow(t('Remaining'), formatMoney(plan.remaining, plan.currency))
    );
  } else {
    list.append(summaryRow(t('Amount'), order.amount, 'summary__amount'));
  }

  list.append(summaryRow(t('Status'), status));
  summary.replaceChildren(list);
}

function renderOrderStep(errorText = '') {
  state.order = null;
  state.plan = null;
  orderForm({ id: state.id, errorText, lookup: loadOrder, friendly });
}

async function loadOrder(id) {
  const data = await get({ order: id });

  if (!data.found) throw new UserError('Order not found. Check the number and try again.');

  Object.assign(state, { id, order: data, country: null, plan: null, methods: [], method: null });
  renderSummary();

  if (await window.FormisVerification.resume(null, id, data.paid ? 'paid' : data.depositPaid ? 'deposit_received' : 'open')) return;
  if (data.paid) return renderDone('paid');
  if (/^cancelled$/i.test(data.stage)) return renderDone('cancelled');

  if (data.depositPaid) {
    const opened = await loadMethods(true).catch(() => false);
    if (opened) return;
  }

  renderCountryStep();
}

function renderCountryStep() {
  countryForm({ state, available: countries, back: renderOrderStep, loadMethods, friendly });
}

async function loadMethods(auto = false) {
  const code = state.country?.code || '';
  const data = await get({ methods: 1, order: state.id, country: code });

  if (!data.found) throw new UserError('Order not found. Please start again.');
  if (!Array.isArray(data.methods) || !data.plan) throw new UserError('Payment methods are temporarily unavailable. Please contact us.');
  if (auto && !data.country) return false;

  if (data.country) state.country = countries.find((item) => item.code === data.country) || { code: data.country, name: data.country };

  if (data.plan.reason === 'promo_split') {
    state.plan = null;
    renderSummary();
    const body = make('div', 'panel__body');
    body.append(noticeNode(t('This amount cannot be split into two DCard payments. Contact us before buying certificates.'), 'notice--error'),
      window.PayUI.button(t('Change country'), 'btn btn--ghost', renderCountryStep));
    showPanel(3, t('Payment method'), body);
    return true;
  }
  state.plan = data.plan;
  renderSummary();

  if (data.plan.phase === 'paid') {
    renderDone('paid');
    return true;
  }

  if (!data.plan.total) throw new UserError('The price for this order is not set yet. Please contact us.');

  if (data.plan.phase === 'wait') {
    renderDone('wait');
    return true;
  }

  const methods = data.methods
    .filter((item) => item.method !== 'card' || state.country?.code !== 'RU')
    .sort((a, b) => Number(b.method === 'card') - Number(a.method === 'card'));
  if (!methods.length) throw new UserError('No payment method is set up for this country yet. Please contact us.');

  state.methods = methods;
  state.method = methods[0];
  renderPaymentStep();
  return true;
}

function renderPaymentStep() {
  const { id, method, country, plan } = state;
  const kind = method.method;
  paymentForm({
    state, kind, slug: null, url: safeUrl(method.details, false), cardLabel: t('Card number'),
    depositNote: t('The deposit is non-refundable. Work starts after we confirm it.'),
    onChoice: renderPaymentStep, onBack: renderCountryStep, onDone: renderDone, friendly,
    saveChoice: () => post({ action: 'method', order: id, method: kind, country: country.code }),
    report: () => post({action: 'paid', order: id, phase: plan.phase})
  });
}

function renderDone(kind) {
  if (kind === 'reported' || kind === 'cert') renderSummary(true);
  const final = state.plan?.phase === 'final';
  const texts = {
    paid: ['This order is already paid', 'Thank you! Nothing else is needed for this order.'],
    wait: ['Deposit received', 'Thank you! Your project is in progress. The remaining payment opens here when your order is marked Done.'],
    cancelled: ['Order cancelled', 'This order was cancelled because the deposit was not received in time. Please contact us if you want to restore it.'],
    reported: [
      'Payment reported',
      final
        ? 'Thank you! We will check the payment. After it is confirmed you will be able to download your website.'
        : 'Thank you! We will check the deposit. Work starts after it is confirmed.',
    ],
    cert: [
      'Certificates received',
      final
        ? 'Thank you! We will check your certificates. After they are confirmed you will be able to download your website.'
        : 'Thank you! We will check your certificates. Work starts after the deposit is confirmed.',
    ],
  };
  const [title, text] = texts[kind];
  const body = make('div', 'panel__body');
  const actions = make('div', 'actions');
  const track = make('a', 'btn', t('Track my order'));
  const home = make('a', 'btn btn--ghost', t('Back to formis.space'));

  track.href = `/?order=${encodeURIComponent(state.id)}`;
  home.href = '/';
  actions.append(track, home);
  body.append(noticeNode(t(text), kind === 'cancelled' ? 'notice--error' : 'notice--ok'), actions);
  showPanel(4, t(title), body);
}

const home = make('a', 'back-link');
home.href = '/';
home.append(icon('back'), 'formis.space');
document.getElementById('top').prepend(home);
document.getElementById('foot').append(support('formisworkk@gmail.com'));

const linkedOrder = new URLSearchParams(window.location.search).get('order');

if (linkedOrder) {
  state.id = linkedOrder.trim().slice(0, 24);
  loadOrder(state.id).catch((err) => renderOrderStep(friendly(err, 'Could not load the order. Please try again later.')));
} else {
  renderOrderStep();
}
