'use strict';

const { config, get, post, maskClient } = window.FormisStudio;

const modal = document.getElementById('modal');
const modalTitle = document.getElementById('modal-title');
const modalBody = document.getElementById('modal-body');
const sheetCache = {};
const params = new URLSearchParams(location.search);
let pendingOrder = '';
let pendingTemplate = '';

const siteTypes = ['Bio site', 'Other site'];
const messengers = ['Telegram', 'WhatsApp', 'Viber', 'Instagram', 'Other'];
const usernameHints = {
  Telegram: '@username',
  WhatsApp: 'Phone number',
  Viber: 'Phone number',
  Instagram: '@username',
  Other: 'Username or phone number'
};
const aboutText = [
  'FORMIS is a design and web development studio. We build websites for people and businesses, from one-page bio sites to full projects.',
  'We take care of the whole path: design, development and launch. You describe the idea, we turn it into a clean and fast website.',
  'Every project is made by hand and adjusted to the person behind it.'
];

const sections = {
  order: { title: 'Order a website', render: renderOrder },
  reviews: { title: 'Reviews', render: renderReviews },
  work: { title: 'Our work', render: renderWork },
  about: { title: 'About us', render: renderAbout },
  pricing: { title: 'Pricing', render: renderPricing },
  pay: { title: 'Pay for an order', render: renderPay },
  guides: { title: 'Instructions', render: renderGuides },
  contact: { title: 'Contact us', render: renderContact }
};

function createElement(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }

  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }

  return rows;
}

async function loadSheet(name) {
  if (sheetCache[name]) return sheetCache[name];

  const url = `https://docs.google.com/spreadsheets/d/${config.sheets[name]}/gviz/tq?tqx=out:csv`;
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('Sheet request failed');

  const [headers = [], ...rows] = parseCsv(await response.text());
  const keys = headers.map((header) => header.trim().toLowerCase());

  sheetCache[name] = rows
    .map((row) => Object.fromEntries(keys.map((key, index) => [key, (row[index] || '').trim()])))
    .filter((record) => Object.values(record).some(Boolean));

  return sheetCache[name];
}

function safeUrl(value) {
  if (!value || !value.trim()) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    return ['http:', 'https:'].includes(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

function createCards(records, buildCard, emptyText) {
  if (!records.length) return createElement('p', 'modal__note', emptyText);

  const list = createElement('div', 'cards');
  records.forEach((record) => list.append(buildCard(record)));
  return list;
}

function renderAbout() {
  const text = createElement('div', 'modal__text');
  aboutText.forEach((paragraph) => text.append(createElement('p', '', paragraph)));
  return text;
}

async function renderPricing() {
  const records = await loadSheet('pricing');

  return createCards(records, (item) => {
    const card = createElement('article', 'card');
    card.append(
      createElement('h3', 'card__title', item.title),
      createElement('p', 'card__text', item.description),
      createElement('p', 'card__price', item.price)
    );
    return card;
  }, 'Prices will appear here soon.');
}

async function renderReviews() {
  const records = await loadSheet('reviews');

  return createCards(records, (item) => {
    const card = createElement('article', 'card');
    const url = safeUrl(item.link);

    card.append(
      createElement('h3', 'card__title', item.username),
      createElement('p', 'card__text', item.review)
    );

    if (url) {
      const link = createElement('a', 'card__link', url.hostname.replace(/^www\./, ''));
      link.href = url.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      card.append(link);
    }

    return card;
  }, 'Reviews will appear here soon.');
}

async function renderWork() {
  const records = await loadSheet('works');

  return createCards(records, (item) => {
    const url = safeUrl(item.link);
    const card = createElement(url ? 'a' : 'article', 'card');

    if (url) {
      card.href = url.href;
      card.target = '_blank';
      card.rel = 'noopener noreferrer';
    }

    card.append(
      createElement('h3', 'card__title', item.title || url?.hostname.replace(/^www\./, '')),
      createElement('p', 'card__link', url ? url.hostname.replace(/^www\./, '') : '')
    );

    return card;
  }, 'Our work will appear here soon.');
}

async function renderGuides(slug) {
  const records = await loadSheet('guides');
  if (slug) {
    const item = records.find(({ title }) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') === slug);
    if (item) return createGuide(item);
  }

  return createCards(records, (item) => {
    const card = createElement('button', 'card card--button');
    card.type = 'button';
    card.append(
      createElement('h3', 'card__title', item.title),
      createElement('p', 'card__link', 'Read guide')
    );
    card.addEventListener('click', () => {
      modalBody.replaceChildren(createGuide(item));
      modalBody.scrollTop = 0;
      modalBody.querySelector('.guide__back').focus({ preventScroll: true });
    });
    return card;
  }, 'Instructions will appear here soon.');
}

function createGuide(item) {
  const article = createElement('article', 'guide');
  const back = createElement('button', 'guide__back', '← All instructions');
  const text = createElement('div', 'modal__text');

  back.type = 'button';
  back.addEventListener('click', () => openSection('guides'));

  item.text.split(/\n+/).forEach((line) => text.append(createElement('p', '', line)));
  article.append(back, createElement('h3', 'guide__title', item.title), text);

  return article;
}

function createChoice(options, onChange = () => {}) {
  const group = createElement('div', 'choice');
  let value = '';

  group.setAttribute('role', 'radiogroup');

  options.forEach((option, index) => {

    const button = createElement('button', 'choice__item', option);
    button.type = 'button';
    button.setAttribute('role', 'radio');
    button.tabIndex = index ? -1 : 0;
    button.setAttribute('aria-checked', 'false');

    button.addEventListener('click', () => {
      value = option;
      group.querySelectorAll('.choice__item').forEach((item) => {
        item.tabIndex = item === button ? 0 : -1;
        item.setAttribute('aria-checked', String(item === button));
      });
      onChange(option);
    });

    button.addEventListener('keydown', (event) => {
      const direction = { ArrowUp: -1, ArrowLeft: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
      if (!direction) return;
      event.preventDefault();
      const next = group.children[(index + direction + options.length) % options.length];
      next.focus();
      next.click();
    });
    group.append(button);
  });

  return {
    node: group,
    get value() {
      return value;
    }
  };
}

function createInput(tag, placeholder, label, maxLength) {
  const input = createElement(tag, 'input');
  input.placeholder = placeholder;
  input.maxLength = maxLength;
  input.setAttribute('aria-label', label);

  if (tag === 'textarea') input.rows = 4;
  else input.type = 'text';

  return input;
}

function createField(label, control) {
  const choice = control.getAttribute('role') === 'radiogroup';
  const field = createElement(choice ? 'div' : 'label', 'field');
  if (choice) control.setAttribute('aria-label', label);
  field.append(createElement('span', 'field__label', label), control);
  return field;
}

function createSuccess(messenger, code, promo, rubPlan) {
  const success = createElement('div', 'success');
  const pay = createElement('a', 'button form__submit', 'Pay deposit');
  const number = createElement('div', 'order-number');
  const copy = createElement('button', 'copy-number', 'Copy');
  copy.type = 'button';
  copy.setAttribute('aria-live', 'polite');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(String(code));
      copy.textContent = 'Copied';
    } catch {
      copy.textContent = 'Select the number to copy';
    }
  });
  number.append(createElement('span', 'card__price', `Order number: ${code}`), copy);

  pay.href = `/pay/?order=${encodeURIComponent(code)}`;
  const russia = promo !== 'applied' ? 'The deposit for Russia is 50%.'
    : rubPlan ? `In Russia, the discounted total rounds down to ₽${rubPlan.total} for DCard payments. Pay ₽${rubPlan.deposit} now and ₽${rubPlan.remaining} on completion.`
    : 'For Russia, check FORMIS Pay before buying any gift cards.';

  success.append(
    createElement('h3', 'card__title', 'Request sent'),
    number,
    createElement('p', 'card__text', `The standard deposit is 40%. ${russia} Work starts after the non-refundable deposit. Unpaid orders expire after 5 days.`),
    pay,
    createElement('p', 'card__text', `Save this number, you will need it to pay and check your order. We will contact you in ${messenger} once we review your request. It may take a little time, but we always reply.`)
  );

  return success;
}

function createMore(fields) {
  const node = createElement('div', 'more');
  const toggle = createElement('button', 'more__toggle', 'Add more details');
  const panel = createElement('div', 'more__panel');
  const inner = createElement('div', 'more__inner');

  toggle.type = 'button';
  toggle.setAttribute('aria-expanded', 'false');
  panel.inert = true;
  inner.append(...fields);
  panel.append(inner);
  node.append(toggle, panel);

  toggle.addEventListener('click', () => {
    const open = node.classList.toggle('is-open');
    toggle.setAttribute('aria-expanded', String(open));
    panel.inert = !open;
  });

  return node;
}

function createConsent() {
  const node = createElement('label', 'consent');
  const box = createElement('input');
  const text = createElement('span');
  const [start, termsText, middle, privacyText, end] = 'I agree with the [terms of work] and [privacy policy]. I understand that the deposit is non-refundable.'.split(/[\[\]]/);
  const terms = createElement('a', '', termsText);
  const privacy = createElement('a', '', privacyText);

  box.type = 'checkbox';

  [[terms, 'terms-of-work'], [privacy, 'privacy-policy']].forEach(([link, slug]) => {
    link.href = `?guide=${slug}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  });

  text.append(start, terms, middle, privacy, end);
  node.append(box, text);

  return { node, box };
}
function renderOrder() {
  const form = createElement('form', 'form');
  form.noValidate = true;

  const siteType = createChoice(siteTypes);
  const username = createInput('input', 'Choose a messenger first', 'Username', 64);
  const messenger = createChoice(messengers, (value) => {
    username.placeholder = usernameHints[value];
  });
  messenger.node.classList.add('choice--messenger');
  const description = createInput('textarea', 'What should the website be about?', 'Website description', 1500);
  if (pendingTemplate) {
    description.value = `Template: ${pendingTemplate}\n`;
    pendingTemplate = '';
  }
  const note = createInput('textarea', 'Anything else we should know (optional)', 'Note', 800);
  const deadline = createInput('input', 'Desired deadline (optional)', 'Deadline', 64);
  const example = createInput('input', 'Link to a site you like (optional)', 'Example', 200);
  const promo = createInput('input', 'Promo code (optional)', 'Promo code', 32);
  const more = createMore([
    createField('Note', note),
    createField('Deadline', deadline),
    createField('Example', example),
    createField('Promo code', promo)
  ]);
  const consent = createConsent();
  const trap = createElement('input', 'form__trap');
  const error = createElement('p', 'form__error');
  const submit = createElement('button', 'button form__submit', 'Send request');
  const hint = createElement('p', 'form__hint', 'We’ll contact you in your chosen messenger. The non-refundable deposit is 40% or 50% in Russia. With a promo code in Russia, we round the discounted total down to a multiple of ₽500 and take the larger share first if the split is uneven.');

  trap.type = 'text';
  trap.tabIndex = -1;
  trap.autocomplete = 'off';
  trap.setAttribute('aria-hidden', 'true');
  error.setAttribute('role', 'alert');
  submit.type = 'submit';

  form.append(
    createField('Website type', siteType.node),
    createField('Messenger', messenger.node),
    createField('Your username', username),
    createField('Description', description),
    more,
    consent.node,
    trap,
    error,
    submit,
    hint
  );

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;

    const data = {
      siteType: siteType.value,
      messenger: messenger.value,
      username: username.value.trim(),
      description: description.value.trim(),
      note: note.value.trim(),
      deadline: deadline.value.trim(),
      example: example.value.trim(),
      promo: promo.value.trim(),
      website: trap.value
    };

    if (!data.siteType || !data.messenger || !data.username || !data.description) {
      error.textContent = 'Please choose a website type and messenger, then fill in your username and description.';
      return;
    }

    if (!consent.box.checked) {
      error.textContent = 'Please accept the terms of work to continue.';
      return;
    }

    error.textContent = '';
    submit.disabled = true;
    submit.textContent = 'Sending…';

    try {
      const { code, promo: promoStatus, discount, rubPlan } = await post(data);
      const view = createSuccess(data.messenger, code, promoStatus, rubPlan);

      if (promoStatus === 'applied') {
        view.append(createElement('p', 'card__text', `Promo code applied: -${discount}%`));
      }

      if (promoStatus === 'invalid') {
        view.append(createElement('p', 'form__error', 'Promo code not found. The order was created at full price.'));
      }

      if (!form.isConnected) return;
      modalBody.replaceChildren(view);
      modalBody.scrollTop = 0;
    } catch {
      error.textContent = 'Could not send the form. Check your connection and try again.';
      submit.disabled = false;
      submit.textContent = 'Send request';
    }
  });

  return form;
}

function createStatus({ paid, depositPaid }, cancelled) {
  if (cancelled) return createElement('span', 'status status--unpaid', 'Cancelled');
  const label = paid ? 'Paid' : depositPaid ? 'Deposit paid' : 'Awaiting deposit';
  return createElement('span', `status ${paid || depositPaid ? 'status--paid' : 'status--unpaid'}`, label);
}

function createReceiptRow(label, value) {
  const row = createElement('div', 'receipt__row');
  const term = createElement('dt', 'receipt__label', label);
  const details = createElement('dd', 'receipt__value');

  if (value instanceof Node) details.append(value);
  else details.textContent = value;

  row.append(term, details);
  return row;
}

function createOrderView(order, id) {
  const view = createElement('div', 'receipt');
  const list = createElement('dl', 'receipt__list');
  const cancelled = !order.paid && /^cancelled$/i.test(order.stage);

  list.append(
    createReceiptRow('Client', maskClient(order.username)),
    createReceiptRow('Amount to pay', order.amount),
    createReceiptRow('Status', createStatus(order, cancelled))
  );

  if (order.stage && !cancelled) list.append(createReceiptRow('Stage', order.stage));

  view.append(list);

  if (cancelled) {
    view.append(createElement('p', 'modal__note', 'Contact us if you want to restore this order.'));
  } else if (order.paid) {
    view.append(createElement('p', 'modal__note', 'This order is already paid. Thank you!'));
  } else {
    const payLink = createElement('a', 'button form__submit', 'Pay on FORMIS Pay');
    payLink.href = `/pay/?order=${encodeURIComponent(id)}`;
    view.append(createElement('p', 'modal__note', 'Choose your country and get payment instructions.'), payLink);
  }

  if (order.paid && /^done$/i.test(order.stage)) view.append(createDownloadBlock(id));

  return view;
}

function renderPay() {
  const lookup = createElement('div', 'lookup');
  const form = createElement('form', 'form');
  const input = createInput('input', 'For example, 12345', 'Order number', 32);
  const error = createElement('p', 'form__error');
  const submit = createElement('button', 'button form__submit', 'Find order');
  const result = createElement('div', 'pay__result');

  form.noValidate = true;
  submit.type = 'submit';
  error.setAttribute('role', 'alert');

  form.append(createField('Order number', input), error, submit);
  result.setAttribute('aria-live', 'polite');
  lookup.append(form, result);
  input.addEventListener('input', () => {
    result.replaceChildren();
    error.textContent = '';
  });

  if (pendingOrder) {
    input.value = pendingOrder;
    pendingOrder = '';
    setTimeout(() => form.requestSubmit(), 0);
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;

    const id = input.value.trim();

    if (!id) {
      error.textContent = 'Enter your order number.';
      return;
    }

    error.textContent = '';
    result.replaceChildren();
    submit.disabled = true;
    input.readOnly = true;
    submit.textContent = 'Searching…';

    try {
      const order = await get({ order: id });

      if (order.found) result.replaceChildren(createOrderView(order, id));
      else error.textContent = 'Order not found. Check the number and try again.';
    } catch {
      error.textContent = 'Could not load the order. Please try again later.';
    }

    submit.disabled = false;
    input.readOnly = false;
    submit.textContent = 'Find order';
  });

  return lookup;
}

// A late response must not replace a section opened later.
let renderId = 0;
let returnFocus = null;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

async function openSection(name, guideSlug) {
  const section = sections[name];
  const id = ++renderId;
  modalTitle.textContent = section.title;
  modalBody.replaceChildren(createSkeleton());
  modalBody.scrollTop = 0;
  modalBody.setAttribute('aria-busy', 'true');
  if (!modal.open) modal.showModal();

  try {
    const content = await section.render(guideSlug);
    if (id === renderId) modalBody.replaceChildren(content);
  } catch {
    if (id !== renderId) return;
    const retry = createElement('button', 'button', 'Try again');
    retry.type = 'button';
    retry.addEventListener('click', () => openSection(name, guideSlug));
    const error = createElement('p', 'form__error', 'Could not load this section. Check your connection.');
    error.setAttribute('role', 'alert');
    const message = createElement('div', 'cards');
    message.append(error, retry);
    modalBody.replaceChildren(message);
  } finally {
    if (id === renderId) modalBody.removeAttribute('aria-busy');
  }
}

async function closeModal() {
  if (modal.classList.contains('is-closing')) return;
  ++renderId;
  modal.classList.add('is-closing');
  if (!reducedMotion.matches && modal.getAnimations) {
    await Promise.allSettled(modal.getAnimations().map(animation => animation.finished));
  }
  modal.close();
  modal.classList.remove('is-closing');
  modalBody.replaceChildren();
  returnFocus?.focus({ preventScroll: true });
  returnFocus = null;
}

document.querySelectorAll('[data-tile], [data-target]').forEach((button) => {
  button.setAttribute('aria-haspopup', 'dialog');
  button.addEventListener('click', () => {
    const fromMenu = button.closest('nav.is-open');
    returnFocus = fromMenu ? document.querySelector('.menu-toggle') : button;
    if (assistant.classList.contains('is-open')) setAssistantOpen(false);
    openSection(button.dataset.tile || button.dataset.target);
  });
});

modal.querySelector('.modal__close').addEventListener('click', closeModal);
modal.addEventListener('click', (event) => {
  if (event.target === modal) closeModal();
});
modal.addEventListener('cancel', (event) => {
  event.preventDefault();
  closeModal();
});

function createSkeleton() {
  const list = createElement('div', 'skeleton');
  for (let i = 0; i < 3; i++) list.append(createElement('div', 'skeleton__card'));
  return list;
}

const ticketTypes = ['Order question', 'Payment', 'Technical issue', 'Other'];
const ticketDigits = 4;

function createBubble(author, text, className) {
  const bubble = createElement('div', `bubble ${className}`);
  bubble.append(createElement('span', 'bubble__author', author), createElement('p', 'bubble__text', text));
  return bubble;
}

function showChat(ticket) {
  const chat = createElement('div', 'chat');
  const back = createElement('button', 'guide__back', '← Back');
  const head = createElement('div', 'chat__head');
  const messages = createElement('div', 'chat__messages');

  back.type = 'button';
  back.addEventListener('click', () => openSection('contact'));

  head.append(
    createElement('h3', 'guide__title', `Ticket ${ticket.ticket}`),
    createElement('p', 'card__text', [ticket.type, ticket.created].filter(Boolean).join(' · '))
  );

  messages.append(createBubble('You', ticket.message, 'bubble--client'));

  if (ticket.reply) {
    messages.append(createBubble('FORMIS', ticket.reply, 'bubble--team'));
  } else {
    messages.append(createElement('p', 'chat__wait', 'No reply yet. We will answer here, check again a bit later.'));
  }

  chat.append(back, head, messages);

  if (!ticket.reply) {
    const refresh = createElement('button', 'button form__submit form__submit--ghost', 'Check for reply');
    refresh.type = 'button';

    refresh.addEventListener('click', async () => {
      refresh.disabled = true;
      refresh.textContent = 'Checking…';

      try {
        const fresh = await get({ ticket: ticket.ticket });
        if (chat.isConnected) showChat(fresh.found ? fresh : ticket);
      } catch {
        refresh.disabled = false;
        refresh.textContent = 'Check for reply';
      }
    });

    chat.append(refresh);
  }

  modalBody.replaceChildren(chat);
  modalBody.scrollTop = 0;
}

function createTicketSuccess(ticket) {
  const success = createElement('div', 'success');
  success.append(
    createElement('h3', 'card__title', 'Message sent'),
    createElement('p', 'card__price', ticket),
    createElement('p', 'card__text', 'Save this number. Enter it below to see our reply.')
  );
  return success;
}

function createTicketForm() {
  const form = createElement('form', 'form');
  const type = createChoice(ticketTypes);
  const message = createInput('textarea', 'Describe your problem', 'Message', 1500);
  const trap = createElement('input', 'form__trap');
  const error = createElement('p', 'form__error');
  const submit = createElement('button', 'button form__submit', 'Send message');

  form.noValidate = true;
  trap.type = 'text';
  trap.tabIndex = -1;
  trap.autocomplete = 'off';
  trap.setAttribute('aria-hidden', 'true');
  submit.type = 'submit';
  error.setAttribute('role', 'alert');

  form.append(
    createElement('h3', 'card__title', 'Write to us'),
    createField('Problem type', type.node),
    createField('Message', message),
    trap,
    error,
    submit
  );

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;

    const data = { type: type.value, message: message.value.trim(), website: trap.value };

    if (!data.type || !data.message) {
      error.textContent = 'Choose a problem type and describe the problem.';
      return;
    }

    error.textContent = '';
    submit.disabled = true;
    submit.textContent = 'Sending…';

    try {
      const { ticket } = await post({ action: 'ticket', ...data });
      form.replaceWith(createTicketSuccess(ticket));
    } catch {
      error.textContent = 'Could not send the message. Try again later.';
      submit.disabled = false;
      submit.textContent = 'Send message';
    }
  });

  return form;
}

function createTicketLookup() {
  const block = createElement('div', 'lookup');
  const row = createElement('label', 'input lookup__row');
  const input = createInput('input', '0'.repeat(ticketDigits), 'Ticket number', 10);
  const status = createElement('p', 'form__hint');

  input.inputMode = 'numeric';
  input.autocomplete = 'off';
  row.append(createElement('span', 'lookup__prefix', 'C'), input);
  block.append(createElement('h3', 'card__title', 'Open an existing ticket'), row, status);

  input.addEventListener('input', async () => {
    input.value = input.value.replace(/\D/g, '').slice(0, ticketDigits);
    status.className = 'form__hint';
    status.textContent = '';

    if (input.value.length < ticketDigits) return;

    const value = input.value;
    status.textContent = 'Checking…';

    try {
      const ticket = await get({ ticket: `C${value}` });

      if (!input.isConnected || input.value !== value) return;

      if (ticket.found) {
        showChat(ticket);
      } else {
        status.className = 'form__error';
        status.textContent = 'Ticket not found. Check the number.';
      }
    } catch {
      status.className = 'form__error';
      status.textContent = 'Could not load the ticket. Try again later.';
    }
  });

  return block;
}

function renderContact() {
  const wrapper = createElement('div', 'contact');
  wrapper.append(createTicketForm(), createElement('div', 'contact__divider', 'or'), createTicketLookup());
  return wrapper;
}

const assistant = document.getElementById('assistant');
const assistantToggle = document.querySelector('.assistant-toggle');
const assistantMessages = document.getElementById('assistant-messages');
const assistantForm = document.getElementById('assistant-form');
const assistantInput = assistantForm.querySelector('input');
const assistantSend = assistantForm.querySelector('button');
const assistantHistory = [];
const quickQuestions = ['How do I order a website?', 'How do I pay?', 'What does it cost?'];
let assistantStarted = false;
let assistantBusy = false;
async function askAssistant(messages) {
  const response = await fetch(config.assistantEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(45000),
    body: JSON.stringify({ messages })
  });

  if (!response.ok) throw new Error('Assistant request failed');

  const data = await response.json();
  const text = [data.reply, data.text, data.message, data.choices?.[0]?.message?.content].find((value) => typeof value === 'string');

  if (!text) throw new Error('Empty reply');
  return text;
}

function parseReply(raw) {
  const ids = [...raw.matchAll(/\[\[show:([a-z]+)\]\]/g)].map((match) => match[1]);

  return {
    text: raw.replace(/\[\[show:[a-z]+\]\]/g, '').trim(),
    targets: [...new Set(ids)].filter((id) => Object.hasOwn(sections, id)).slice(0, 2)
  };
}

function addMessage(role, text, targets = []) {
  const message = createElement('div', `assistant__msg assistant__msg--${role}`);
  message.append(createElement('p', '', text));

  if (targets.length) {
    const chips = createElement('div', 'assistant__chips');

    targets.forEach((id) => {
      const chip = createElement('button', 'assistant__chip', sections[id].title);
      chip.type = 'button';

      chip.addEventListener('click', () => {
        setAssistantOpen(false);
        returnFocus = assistantToggle;
        openSection(id);
      });

      chips.append(chip);
    });

    message.append(chips);
  }

  assistantMessages.append(message);
  assistantMessages.scrollTop = assistantMessages.scrollHeight;
  return message;
}

function addTyping() {
  const typing = createElement('div', 'assistant__msg assistant__msg--assistant assistant__msg--typing');
  typing.append(createElement('span'), createElement('span'), createElement('span'));
  assistantMessages.append(typing);
  assistantMessages.scrollTop = assistantMessages.scrollHeight;
  return typing;
}

async function sendAssistantMessage(text) {
  if (assistantBusy || !text) return;

  assistantBusy = true;
  assistantSend.disabled = true;
  assistantMessages.querySelector(':scope > .assistant__chips')?.remove();

  addMessage('user', text);
  assistantHistory.push({ role: 'user', content: text });

  const typing = addTyping();

  try {
    const { text: reply, targets } = parseReply(await askAssistant(assistantHistory.slice(-10)));

    typing.remove();
    assistantHistory.push({ role: 'assistant', content: reply });
    addMessage('assistant', reply, targets);

  } catch {
    typing.remove();
    assistantHistory.pop();
    addMessage('assistant', 'The assistant is unavailable right now. Please try again later or use Contact us.');
  } finally {
    assistantBusy = false;
    assistantSend.disabled = false;
  }
}

function startAssistant() {
  assistantStarted = true;
  addMessage('assistant', 'Hi! I can help you order a website, find prices or answer questions about FORMIS.');

  const chips = createElement('div', 'assistant__chips');

  quickQuestions.forEach((question) => {
    const chip = createElement('button', 'assistant__chip', question);
    chip.type = 'button';
    chip.addEventListener('click', () => sendAssistantMessage(question));
    chips.append(chip);
  });

  assistantMessages.append(chips);
}

function setAssistantOpen(open) {
  assistant.classList.toggle('is-open', open);
  assistant.inert = !open;
  assistantToggle.setAttribute('aria-expanded', String(open));

  if (!open) {
    assistantToggle.focus({ preventScroll: true });
    return;
  }

  if (!assistantStarted) startAssistant();
  if (window.matchMedia('(hover: hover)').matches) assistantInput.focus();
}

assistantToggle.addEventListener('click', () => setAssistantOpen(!assistant.classList.contains('is-open')));
assistant.querySelector('.assistant__close').addEventListener('click', () => setAssistantOpen(false));

assistantForm.addEventListener('submit', (event) => {
  event.preventDefault();

  const text = assistantInput.value.trim();
  assistantInput.value = '';
  sendAssistantMessage(text);
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && assistant.classList.contains('is-open') && !modal.open) setAssistantOpen(false);
});

assistant.inert = true;

const linkedCode = params.get('code') || '';

function formatSize(bytes) {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function createDownloadBlock(id) {
  const block = createElement('form', 'form download');
  const input = createInput('input', 'Download code', 'Download code', 40);
  const error = createElement('p', 'form__error');
  const submit = createElement('button', 'button form__submit', 'Find my files');
  const result = createElement('div', 'download__result');

  block.noValidate = true;
  submit.type = 'submit';
  error.setAttribute('role', 'alert');
  input.value = linkedCode;

  block.append(
    createElement('h3', 'card__title', 'Download your website'),
    createField('Download code', input),
    error,
    submit,
    result
  );

  block.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;

    const code = input.value.trim();

    if (!code) {
      error.textContent = 'Enter the download code we sent you.';
      return;
    }

    error.textContent = '';
    result.replaceChildren();
    submit.disabled = true;
    submit.textContent = 'Checking…';

    try {
      const query = `order=${encodeURIComponent(id)}&code=${encodeURIComponent(code)}`;
      const response = await fetch(`${config.filesEndpoint}/info?${query}`, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error('File lookup failed');
      const info = await response.json();

      if (info.ok) {
        const until = new Date(info.until).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
        const link = createElement('a', 'button form__submit', `Download ${info.name} (${formatSize(info.size)})`);

        link.href = `${config.filesEndpoint}/download?${query}`;
        result.append(link, createElement('p', 'form__hint', `Available until ${until}. Please keep your own copy.`));
      } else {
        error.textContent = info.error || 'Wrong code. If you think this is a mistake, use Contact us.';
      }
    } catch {
      error.textContent = 'Could not check the files. Please try again later.';
    }

    submit.disabled = false;
    submit.textContent = 'Find my files';
  });

  return block;
}

// Restore deep links only after all form controls and listeners are initialized.
const template = (params.get('template') || '').toLowerCase();
if (params.get('order')) {
  pendingOrder = params.get('order');
  openSection('pay');
} else if (/^[a-z]{2,10}-\d{1,3}$/.test(template)) {
  if (document.querySelector('.shortcut--locked')) {
    const lang = params.get('lang');
    location.replace(lang === 'ru' || lang === 'en' ? `/templates/?lang=${lang}` : '/templates/');
  } else {
    pendingTemplate = template;
    openSection('order');
  }
} else if (params.get('guide')) {
  openSection('guides', params.get('guide'));
}

const cover = document.querySelector('.hero');
const art = cover.querySelector('.art');
const pointerMotion = matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)');
cover.addEventListener('pointermove', (event) => {
  if (!pointerMotion.matches || event.pointerType !== 'mouse') return;
  const rect = cover.getBoundingClientRect();
  const x = (event.clientX - rect.left) / rect.width - .5;
  const y = (event.clientY - rect.top) / rect.height - .5;
  art.style.setProperty('--yaw', (x * 9).toFixed(2) + 'deg');
  art.style.setProperty('--pitch', (y * -7).toFixed(2) + 'deg');
});
cover.addEventListener('pointerleave', () => {
  art.style.removeProperty('--pitch');
  art.style.removeProperty('--yaw');
});
