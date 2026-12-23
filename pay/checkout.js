// Shared checkout views. Each backend controls its own order lookup and payment state.
(() => {
  'use strict';
  const { make, button, icon, inputRow, langSwitch, copyButton, t } = window.PayUI;
  const steps = document.getElementById('steps');
  const summary = document.getElementById('summary');
  const panel = document.getElementById('panel');
  const top = document.getElementById('top');
  top.append(langSwitch());
  summary.setAttribute('aria-label', t('Order summary'));
  window.PayUI.progressSteps(steps);

  // The summary and the form are updated separately in the same turn.
  // Keep the last painted size so the centered card can move with both.
  const card = panel.closest('.card');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let lastHeight = 0;
  let resize;
  if (window.ResizeObserver) {
    new ResizeObserver(([entry]) => { lastHeight = entry.contentRect.height; }).observe(card);
  }

  function fitCard() {
    resize?.cancel();
    if (panel.getBoundingClientRect().top < 0) {
      card.scrollIntoView({ block: 'start' });
      return;
    }
    if (!lastHeight || reducedMotion.matches || !card.animate || window.scrollY > 0) return;
    const height = card.offsetHeight;
    if (Math.abs(lastHeight - height) < 4) return;
    resize = card.animate(
      { height: [lastHeight + 'px', height + 'px'], overflow: ['clip', 'clip'] },
      { duration: 300, easing: 'cubic-bezier(.22,.75,.24,1)' }
    );
  }

  function showPanel(step, title, body) {
    const head = make('div', 'panel__head');
    head.append(make('h1', 'panel__title', title));
    panel.classList.toggle('change-method', step === 3 && !!panel.querySelector('.tabs'));
    panel.replaceChildren(head, body);
    steps.hidden = !step;
    [...steps.children].forEach((item, index) => {
      if (index + 1 === step) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
      const done = index + 1 < step;
      item.classList.toggle('is-done', done);
      item.firstChild.replaceChildren(done ? icon('check') : String(index + 1));
    });
    // Measure once the caller has added help, countries and other optional rows.
    queueMicrotask(fitCard);
  }

  function noticeNode(text, kind = '') {
    const node = make('p', ('notice ' + kind).trim(), text);
    if (kind === 'notice--error') node.setAttribute('role', 'alert');
    node.hidden = !text;
    return node;
  }

  function summaryRow(label, value, className) {
    const row = make('div', 'summary__row');
    const detail = make('dd', className);
    detail.append(value ?? '—');
    row.append(make('dt', 'label', label), detail);
    return row;
  }

  function detailBlock(label, value, copyValue = /^[\d\s]+$/.test(value) ? value.replace(/\s+/g, '') : value) {
    const wrap = make('div', 'detail');
    const row = make('div', 'detail__row');
    row.append(make('div', 'detail__value', value), copyButton(copyValue));
    wrap.append(make('p', 'label', label), row);
    return wrap;
  }

  function support(email, label = t('Contact support')) {
    const mail = make('a', 'support');
    mail.href = 'mailto:' + encodeURIComponent(email).replace('%40', '@');
    mail.append(icon('headset'), label);
    mail.title = email;
    return mail;
  }

  function orderForm({ id, errorText, seller, lookup, friendly }) {
    summary.replaceChildren();
    const form = make('form', 'panel__body order-form');
    const field = make('div', 'field');
    const label = make('label', 'label', t('Order number'));
    const input = make('input', 'input');
    const error = noticeNode(errorText, 'notice--error');
    const submit = make('button', 'btn btn--next', t('Continue'));
    input.id = 'order-input';
    label.htmlFor = input.id;
    input.value = id;
    input.placeholder = seller ? t('e.g. ABC123') : t('e.g. 12345');
    input.autocomplete = 'off';
    input.enterKeyHint = 'go';
    input.autocapitalize = seller ? 'characters' : 'off';
    input.spellcheck = false;
    input.maxLength = 24;
    submit.type = 'submit';

    const paste = button('', 'input-action', async () => {
      try {
        const text = (await navigator.clipboard.readText()).trim();
        if (!text || text.length > input.maxLength) throw new Error();
        input.value = text;
        error.hidden = true;
      } catch {
        error.textContent = t('Paste or type your order number in the field.');
        error.hidden = false;
      }
      input.focus();
    });
    paste.append(icon('paste'));
    paste.title = t('Paste order number');
    paste.setAttribute('aria-label', paste.title);
    field.append(label, inputRow(input, 'hash', paste));
    input.addEventListener('input', () => { error.hidden = true; });

    const help = make('details', 'order-help');
    const question = make('summary');
    question.append(icon('help'), t('Where can I find my order number?'), icon('down'));
    help.append(question, make('p', 'hint', seller
      ? t('Look for the number in the message from {name} or ask them to resend it.', { name: seller })
      : t('We showed it when you sent your request. You can also find it in the message from FORMIS.')));
    form.append(make('p', 'hint', t('Enter your order number to see the amount and available payment methods.')), field, error, submit);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      const number = seller ? input.value.trim().toUpperCase() : input.value.trim();
      if (!number || (seller && !/^[A-Z0-9][A-Z0-9-]{2,23}$/.test(number))) {
        error.textContent = seller ? t('Enter a valid order number (letters, digits and dashes).') : t('Enter your order number.');
        error.hidden = false;
        input.focus();
        return;
      }
      error.hidden = true;
      submit.disabled = input.disabled = paste.disabled = true;
      submit.setAttribute('aria-busy', 'true');
      submit.textContent = t('Checking…');
      try {
        await lookup(number);
      } catch (err) {
        error.textContent = friendly(err, t('Could not load the order. Please try again later.'));
        error.hidden = false;
        submit.disabled = input.disabled = paste.disabled = false;
        submit.removeAttribute('aria-busy');
        submit.textContent = t('Continue');
      }
    });
    showPanel(1, t('Order payment'), form);
    panel.append(help);
  }

  function countryForm({ state, available, errorText, back, loadMethods, friendly }) {
    const body = make('div', 'panel__body');
    const search = make('input', 'input');
    const list = make('div', 'countries');
    const error = noticeNode(errorText, 'notice--error');
    const actions = make('div', 'actions');
    const next = button(t('Continue'), 'btn btn--next');
    const previous = button(t('Change order'), 'btn btn--ghost', () => back());
    search.type = 'search';
    search.placeholder = t('Search country');
    search.autocomplete = 'off';
    search.enterKeyHint = 'search';
    search.setAttribute('aria-label', search.placeholder);
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', t('Country'));

    let selectedOption = null;
    const options = available.map(item => {
      const option = button('', '');
      if (state.country?.code === item.code) selectedOption = option;
      option.setAttribute('aria-pressed', String(option === selectedOption));
      option.append(item.name, make('code', '', item.code), icon('check'));
      option.addEventListener('click', () => {
        state.country = item;
        selectedOption?.setAttribute('aria-pressed', 'false');
        selectedOption = option;
        option.setAttribute('aria-pressed', 'true');
        error.hidden = true;
        next.disabled = false;
      });
      return { item, option };
    });
    const empty = noticeNode(available.length ? t('No countries found.') : t('No countries are set up yet. Please contact the seller.'));
    empty.setAttribute('role', 'status');

    function draw() {
      const query = search.value.trim().toLowerCase();
      const found = options.filter(({ item }) =>
        item.code.toLowerCase() === query || item.name.toLowerCase().includes(query));
      next.disabled = !found.some(({ item }) => item.code === state.country?.code);
      list.replaceChildren(...(found.length ? found.map(({ option }) => option) : [empty]));
      list.scrollTop = 0;
    }

    search.addEventListener('input', draw);
    search.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        list.querySelector('button')?.focus();
      } else if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        const exact = options.find(({ item }) => item.code === search.value.trim().toUpperCase());
        const match = exact?.option || list.querySelector('button:only-child');
        if (match) {
          match.click();
          next.focus();
        }
      }
    });
    list.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      const current = event.target.closest('button');
      if (!current) return;
      event.preventDefault();
      const adjacent = event.key === 'ArrowDown' ? current.nextElementSibling : current.previousElementSibling;
      if (adjacent) adjacent.focus();
      else if (event.key === 'ArrowUp' && search.isConnected) search.focus();
    });
    next.addEventListener('click', async () => {
      error.hidden = true;
      next.disabled = previous.disabled = search.disabled = list.inert = true;
      next.setAttribute('aria-busy', 'true');
      next.textContent = t('Loading…');
      try {
        await loadMethods();
      } catch (err) {
        error.textContent = friendly(err, t('Could not load payment methods. Please try again later.'));
        error.hidden = false;
        next.disabled = previous.disabled = search.disabled = list.inert = false;
        next.removeAttribute('aria-busy');
        next.textContent = t('Continue');
      }
    });
    actions.append(next, previous);
    if (available.length > 8) {
      list.classList.add('countries--searchable');
      body.append(inputRow(search, 'search'));
    }
    body.append(list, error, actions);
    showPanel(2, t('Where are you paying from?'), body);
    draw();
    if (selectedOption) list.scrollTop = selectedOption.offsetTop - list.clientHeight / 2;
  }

  // The studio's older instruction templates included a mandatory comment step.
  // The checkout now provides that code separately for banks that support it.
  function bankInstructions(text) {
    const oldStep = /^(?:write \{order\} in the payment comment|в комментарии к платежу укажите \{order\}|в комментарий для получателя вставьте \{order\}|укажите \{order\} в комментарии к (?:платежу|переводу))[.!]?$/i;
    return String(text || '').split('\n').filter(line => !oldStep.test(line.trim())).join('\n').trim();
  }

  function renderSteps(text, fill) {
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

  function certificateFields(form, submit, error, limit, due) {
    const rows = make('div', 'certs');
    const total = make('p', 'hint');
    const add = button(t('Add another certificate'), 'btn btn--ghost');
    const consent=make('input');
    consent.type='checkbox';
    consent.required=true;
    const label=make('label','hint');
    label.append(consent, ' ', t(due
      ? 'I own these cards and authorize FORMIS to redeem them on the studio’s Donatov.net account for this order. Each activation is final.'
      : 'I own these codes and authorize FORMIS to check the face value on Donatov.net through a cloud browser without redeeming them.'));
    consent.addEventListener('change',update);

    function entries() {
      return [...rows.children].map((row) => {
        const value = row.children[1].value.trim().replace(',', '.');
        const amount = /^\d+(?:\.\d{1,2})?$/.test(value) ? Number(value) : 0;
        return { code: row.children[0].value.trim(), amount };
      });
    }

    function update() {
      const items = entries();
      const sum = items.reduce((cents, item) => cents + Math.round(item.amount * 100), 0);
      const difference = Math.abs(due - sum) / 100;
      total.textContent = due ? t('Entered: {sum} of {due}', { sum: sum / 100, due: due / 100 }) + ' DCoin · '
        + t(sum < due ? '{difference} remaining' : sum > due ? '{difference} over' : 'Total matches', { difference })
        : t('Declared total · {sum} DCoin', { sum: sum / 100 });
      const duplicate=new Set(items.map(item=>item.code.toUpperCase()).filter(Boolean)).size<items.filter(item=>item.code).length;
      error.hidden=!duplicate;
      error.textContent=duplicate?t('Remove duplicate codes.'):'';
      submit.disabled = !consent.checked || duplicate || (!!due && due!==sum) || items.some(item=>!item.code || item.amount<=0);
      add.disabled = rows.children.length >= limit;
    }

    function addRow() {
      if (rows.children.length >= limit) return;
      const row = make('div', 'certs__row');
      const code = make('input', 'input');
      const amount = make('input', 'input certs__amount');
      const remove = button('×', 'certs__remove');

      code.placeholder = t('Certificate code');
      code.type='password';
      code.maxLength = 200;
      code.autocomplete = 'off';
      code.spellcheck = false;
      code.setAttribute('aria-label', t('Certificate code'));
      amount.placeholder = 'DCoin';
      amount.inputMode = 'decimal';
      amount.maxLength = 12;
      amount.setAttribute('aria-label', t('Certificate amount'));
      remove.setAttribute('aria-label', t('Remove certificate'));

      remove.addEventListener('click', () => {
        if (rows.children.length > 1) {
          row.remove();
          consent.checked=false;
        }
        update();
      });

      row.append(code, amount, remove);
      row.addEventListener('input', () => {
        consent.checked=false;
        update();
      });
      rows.append(row);
      consent.checked=false;
      update();
    }

    add.addEventListener('click', addRow);
    form.append(make('p', 'label', t('DCard code and face value in DCoin')), rows, total, add, label, error, submit);
    addRow();
    return () => ({items:entries(),consent:consent.checked && due ? 'redeem-v1' : undefined});
  }

  // A slower write from a previous tab must never overwrite the current selection.
  // Coalesce pending selections. Only an explicit submission can send a report.
  let lastWrite = Promise.resolve();
  let latestChoice;

  function selectMethod(save) {
    latestChoice = save;
    const pending = lastWrite.then(() => {
      if (latestChoice === save) return save();
    });
    lastWrite = pending.catch(() => {});
    return pending;
  }

  function reportForm(body, { kind, state, report, onDone, friendly, slug }, ticket) {
    const cert = kind === 'cert';
    const form = make('form', 'field');
    const error = noticeNode('', 'notice--error');
    const label = ticket && cert ? (ticket.dcardDue ? t('Redeem for {amount} DCoin', { amount: ticket.dcardDue / 100 }) : t('Request DCard check')) : t('I have paid');
    const submit = make('button', 'btn', label);
    submit.type = 'submit';
    const entries = cert ? certificateFields(form, submit, error, 10, ticket.dcardDue) : () => ({});
    if (!cert) form.append(submit, error);

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (body.inert || submit.disabled || !form.isConnected) return;
      const { items, consent } = entries();
      error.hidden = true;
      body.inert = true;
      body.setAttribute('aria-busy', 'true');
      submit.disabled = true;
      submit.textContent = t('Sending…');
      if (ticket) {
        form.reset();
        return window.FormisVerification.submit(slug, ticket, items, consent);
      }
      try {
        await report();
        onDone('reported');
      } catch (err) {
        const text = 'Could not send. Please try again later.';
        error.textContent = friendly(err, t(text));
        body.inert = false;
        body.removeAttribute('aria-busy');
        submit.disabled = false;
        submit.textContent = label;
        error.hidden = false;
        submit.focus({ preventScroll: true });
      }
    });
    return form;
  }

  async function paymentForm(options) {
    const { state, kind, url, cardLabel, depositNote, onChoice, onBack } = options;
    const { method, plan, methods, id } = state;
    const body = make('div', 'panel__body');
    const money = (amount) => window.PayUI.formatMoney(amount, plan.currency);
    const variables = {
      order: id, amount: money(plan.due), due: money(plan.due), total: money(plan.total),
      deposit: money(plan.deposit), remaining: money(plan.remaining), details: method.details || '',
    };
    const fill = (text) => String(text).replace(/\{(order|amount|due|total|deposit|remaining|details)\}/g, (_, key) => variables[key]);

    if (methods.length > 1) {
      const tabs = make('div', 'tabs');
      tabs.setAttribute('role', 'group');
      tabs.setAttribute('aria-label', t('Payment method'));
      methods.forEach((item) => {
        const tab = button(item.title || item.method || t('Payment'), '', () => {
          if (state.method === item) return;
          state.method = item;
          onChoice();
          panel.querySelector('.tabs [aria-pressed="true"]').focus({ preventScroll: true });
        });
        tab.setAttribute('aria-pressed', String(item === method));
        tabs.append(tab);
      });
      body.append(tabs);
    }

    const wait = make('p', 'loading', t('Preparing payment details…'));
    body.append(wait);
    showPanel(3, methods.length > 1 ? t('Payment method') : method.title || t('Payment'), body);
    let ticket;
    try {
      await selectMethod(options.saveChoice);
      if (!body.isConnected) return;
      // Only the studio checkout loads the verification client. Int keeps its manual reports.
      if (options.slug === null) ticket = await window.FormisVerification.prepare({...options,uahQuote:true});
      if (!body.isConnected) return;
      if (ticket?.submitted) return window.FormisVerification.show(options.slug, ticket);
      if (options.slug === null && kind === 'card' && !ticket?.bank) {
        wait.replaceWith(noticeNode(t('Card payments are temporarily unavailable. Please contact support.')));
        body.append(button(t('Try again'), 'btn btn--ghost', onChoice));
        if (onBack) body.append(button(t('Change country'), 'btn btn--ghost', onBack));
        return;
      }
      if (!ticket && kind === 'cert') {
        wait.replaceWith(noticeNode(t('Secure certificate review is unavailable. Please contact support.')));
        if (onBack) body.append(button(t('Change country'), 'btn btn--ghost', onBack));
        return;
      }
    } catch (error) {
      if (!body.isConnected) return;
      const message=error.message==='rate_unavailable'
        ? 'We could not get the NBU rate. Try again before sending a transfer.'
        : 'Payment details could not be verified. Please reload before paying.';
      wait.replaceWith(noticeNode(t(message), 'notice--error'));
      body.append(button(t('Try again'), 'btn btn--ghost', onChoice));
      if (onBack) body.append(button(t('Change country'), 'btn btn--ghost', onBack));
      return;
    }
    wait.remove();
    const dueLabel = plan.phase === 'deposit' && plan.percent != null ? t('Deposit to pay ({percent}%)', { percent: plan.percent })
      : plan.phase === 'final' ? t('Remaining balance to pay') : t('Amount to pay');
    if (ticket?.exchange) {
      const {rate,day}=ticket.exchange;
      const {locale,formatMoney}=window.PayUI;
      const amount=formatMoney(ticket.due/100,'UAH');
      variables.amount=variables.due=amount;
      if (plan.phase==='deposit') variables.deposit=amount;
      if (plan.phase==='final') variables.remaining=amount;
      if (plan.phase==='full') variables.total=amount;
      const date=new Date(day+'T00:00:00Z').toLocaleDateString(locale,{timeZone:'UTC'});
      body.append(detailBlock(t('Transfer this amount in UAH'),amount,(ticket.due/100).toFixed(2)),
        make('p','hint',t('NBU rate on {date} · 1 USD = {rate} UAH',{
          date,rate:rate.toLocaleString(locale,{minimumFractionDigits:4,maximumFractionDigits:4})
        })));
    } else body.append(detailBlock(dueLabel, money(plan.due)));
    if (ticket?.bank) variables.order = ticket.reference;
    else body.append(detailBlock(t('Payment reference (order number)'), id));

    if (kind === 'cert') {
      if(ticket.dcardDue) {
        const required = detailBlock(t('Required for this payment'), ticket.dcardDue/100+' DCoin');
        if (plan.cards?.length && plan.cards.reduce((sum, value) => sum + value, 0) * 100 === ticket.dcardDue) {
          required.append(make('p', 'hint', t('Suggested cards · {cards} DCoin', { cards: plan.cards.join(' + ') })));
        }
        body.append(required, noticeNode(t('1 RUB = 1 DCoin. FORMIS will verify and redeem each card in order. If one fails, earlier cards may already be redeemed. Contact support before trying again.')));
      } else body.append(noticeNode('A DCard check does not pay for this order. No codes will be redeemed. Do not purchase a card for this check.'));
    } else if (url) {
      const link = make('a', 'btn', kind === 'cert' ? t('Open gift card shop') : t('Open payment page'));
      link.href = url.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      body.append(link);
    } else if (method.details) {
      body.append(detailBlock(kind === 'card' ? cardLabel : t('Payment details'), method.details));
    }

    if (ticket?.bank) {
      const optional = make('details');
      optional.append(make('summary', 'hint', t('Transfer comment (optional)')),
        detailBlock(t('Code for the recipient'), ticket.reference),
        make('p', 'hint', t('If your bank offers a message to the recipient, paste only this code. It can help us match your transfer.')));
      body.append(optional);
    }
    const steps = ticket?.bank ? bankInstructions(method.steps) : method.steps;
    const note = ticket?.bank ? bankInstructions(method.note) : method.note;
    if (kind !== 'cert' && steps) body.append(renderSteps(steps, fill));
    if (kind !== 'cert' && note) body.append(noticeNode(fill(note)));
    if (plan.phase === 'deposit') body.append(noticeNode(depositNote));
    if (ticket?.bank) body.append(make('p','hint',t('Send the exact amount, then tap “I have paid”. You can pay without a comment.')));
    body.append(reportForm(body, options, ticket));
    if (onBack) body.append(button(t('Change country'), 'btn btn--ghost', () => onBack()));
    queueMicrotask(fitCard);
  }

  window.Checkout = Object.freeze({ showPanel, noticeNode, summaryRow, paymentForm, support, orderForm, countryForm });
})();
