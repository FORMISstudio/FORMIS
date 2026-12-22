(() => {
  'use strict';
  const { make, button, icon, t, locale } = window.PayUI;
  const endpoint = '/api/verify';
  const cacheKey = (slug, order) => 'formis.receipt.' + (slug ? 'int.' + slug : 'studio') + '.' + order;
  const active = new Set(['VERIFYING', 'PROCESSING', 'PARTIALLY_PAID']);
  const copy = {
    VERIFYING: ['Verifying your payment', 'We’re looking for the code in the transfer comment. If you sent the money without a code, contact support with your order number. Don’t pay again.'],
    PROCESSING: ['Confirming payment', 'We’re updating your order. Please don’t pay again.'],
    PARTIALLY_PAID: ['Partial payment received', 'We’re checking for the remaining amount. Contact support before making another transfer.'],
    PAID: ['Payment successful', 'Your payment has been verified successfully. Your order is now confirmed.'],
    MANUAL_REVIEW: ['Manual verification required', 'Your payment is in the review queue. Please don’t pay again.'],
    FAILED: ['Payment not confirmed', 'Please contact support before trying again.'],
    EXPIRED: ['Verification window closed', 'If you sent a transfer, please contact support with your order ID.'],
    AWAITING_PAYMENT: ['Submission not received', 'Please return to your order and check the payment details.']
  };
  let enabled;
  async function available(slug) {
    if (enabled !== undefined) return enabled;
    const response = await fetch(endpoint, {cache:'no-store', signal:AbortSignal.timeout(7000)});
    if ([404,405].includes(response.status)) return false;
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (typeof data.enabled !== 'boolean') throw new Error();
    enabled = data.enabled && (slug!==null || data.studio);
    return enabled;
  }
  async function request(op, payload) {
    const response = await fetch(endpoint, {
      method:'POST', headers:{'Content-Type':'application/json'}, cache:'no-store',
      referrerPolicy:'no-referrer', redirect:'error', signal:AbortSignal.timeout(23000),
      body:JSON.stringify({op,...payload})
    });
    const data = await response.json();
    if (op==='prepare' && response.ok && (data.certificateHold || data.bankUnavailable)) return null;
    if (!response.ok || !Object.hasOwn(copy, data.status) || data.order !== payload.order ||
        (payload.id && data.id !== payload.id)) throw new Error(data.error);
    return data;
  }
  async function prepare({slug,state,kind,uahQuote}) {
    if (!await available(slug)) return null;
    const { id, country, method, plan } = state;
    const ticket=await request('prepare', { slug, order:id, method:slug ? method.id : kind, country:country.code,
      phase:plan.phase, currency:plan.currency, due:plan.due, uahQuote:kind==='card' && uahQuote===true });
    if(ticket?.bank && !ticket.submitted && (ticket.exchange || ticket.currency!==plan.currency)) {
      if(!uahQuote || plan.currency!=='USD' || ticket.currency!=='UAH' ||
         ticket.exchange?.usdDue!==Math.round(plan.due*100) || !Number.isSafeInteger(ticket.due) || ticket.due<=0 ||
         !Number.isFinite(ticket.exchange?.rate) || ticket.exchange.rate<=0 || !/^\d{4}-\d{2}-\d{2}$/.test(ticket.exchange.day))
        throw new Error('rate_unavailable');
    }
    return ticket;
  }
  function remember(slug, {order,id}) {
    try { localStorage.setItem(cacheKey(slug,order),id); } catch {}
    const url = new URL(location.href);
    url.searchParams.set('order',order);
    history.replaceState(null,'',url);
  }
  function details(receipt, status) {
    const { order, method, received, currency, confirmedAt } = receipt;
    const money = new Intl.NumberFormat(locale, {style:'currency',currency}).format(received/100);
    const rows = [['Order ID', order], ['Payment method',method]];
    if(receipt.exchange) rows.push(['Amount to pay',window.PayUI.formatMoney(receipt.due/100,receipt.currency)]);
    if (receipt.dcardDue) rows.push(['DCard credit',receipt.dcardReceived/100+' of '+receipt.dcardDue/100+' DCoin']);
    else if (received || status==='PAID') rows.push(['Amount received',money]);
    rows.push(['Verification status',t(status[0]+status.slice(1).toLowerCase().replaceAll('_',' '))]);
    if (confirmedAt) rows.push(['Confirmed',new Date(confirmedAt).toLocaleString(locale,{dateStyle:'medium',timeStyle:'short'})]);
    const list = make('dl','verify-data');
    for (const [key,value] of rows) {
      const row = make('div');
      row.append(make('dt','',t(key)),make('dd','',value));
      list.append(row);
    }
    return list;
  }
  function pendingMessage(title, text, retry) {
    const body = make('div','panel__body verify');
    body.append(make('p','hint',t(text)));
    if (retry) body.append(button(t('Check status'),'btn btn--ghost',retry));
    window.Checkout.showPanel(4,t(title),body);
  }
  function show(slug, receipt) {
    remember(slug,receipt);
    if(receipt.certificate) {
      try { sessionStorage.setItem('formis.dcard.'+receipt.id,'1'); } catch {}
    } else {
      try { receipt.certificate=sessionStorage.getItem('formis.dcard.'+receipt.id)==='1'; } catch {}
    }
    document.getElementById('summary').replaceChildren();
    const body = make('div','panel__body verify');
    const identity = {id:receipt.id,order:receipt.order};
    let timer, busy=false, count=0, previous='';
    const refresh = async () => {
      if (busy || !body.isConnected) return;
      clearTimeout(timer);
      busy=true;
      try {
        const fresh=await request('status',identity);
        if (!body.isConnected) return;
        count++;
        receipt={...fresh,certificate:fresh.certificate || receipt.certificate};
        render(false);
      } catch {
        if (body.isConnected) render(true);
      } finally { busy=false; }
    };
    function render(offline) {
      const {status,received,checking} = receipt;
      const pending = active.has(status);
      const delayed = status==='VERIFYING' && (count>=3 || offline);
      const key = [status,received,receipt.dcardReceived,checking,delayed,offline].join('.');
      if (pending && count<60) timer=setTimeout(refresh,count<5?5000:30000);
      if (key===previous) return;
      previous=key;
      const [title,message] = receipt.dcardDue && status==='VERIFYING'
        ? ['Verifying your DCards','We’ll check each card and redeem it on the FORMIS account. You can close this page and come back later.']
        : receipt.dcardDue && status==='MANUAL_REVIEW'
        ? ['DCard review required','A card may already be redeemed. Contact support with your order ID before making another payment.']
        : receipt.certificate && status==='MANUAL_REVIEW'
        ? ['DCard review requested','Your request is in the review queue. The check does not redeem your cards or confirm payment.']
        : delayed ? ['Awaiting payment confirmation',copy.VERIFYING[1]] : copy[status];
      const mark=make('div','verify-mark');
      mark.append(icon(status==='PAID'?'check':pending?'clock':'help'));
      body.dataset.state=status;
      const content=make('div','verify-copy');
      content.append(mark,make('p','hint',t(message)));
      body.replaceChildren(content);
      if (pending) {
        const progress=make('ol','verify-progress');
        const progressText=status==='PROCESSING' ? 'Confirming your order' :
          receipt.dcardDue ? 'Checking card values and wallet credit' :
          status==='PARTIALLY_PAID' ? 'Checking the remaining balance' :
          checking ? 'Checking for a matching transaction' : 'Waiting for a provider check';
        const done=make('li','is-done',t('Payment request received'));
        done.prepend(icon('check'));
        progress.append(done,make('li','is-current',t(progressText)));
        body.append(progress);
      }
      body.append(details(receipt,status));
      if (offline) body.append(make('p','hint',t('Connection interrupted. Showing the last verified status.')));
      if (pending || status==='MANUAL_REVIEW') body.append(button(t('Check status'),'btn btn--ghost',refresh));
      const link=make('a','btn',t(slug?'Back to payment page':'Track my order'));
      link.href=slug ? '/int/p/'+encodeURIComponent(slug) : '/?order='+encodeURIComponent(receipt.order);
      body.append(link);
      window.Checkout.showPanel(4,t(title),body);
      const finalStep = document.querySelector('#steps li:last-child b');
      if (finalStep) finalStep.textContent = t(status==='PAID' ? 'Done' : 'Review');
    }
    render(false);
  }
  async function submit(slug, ticket, items, authorization) {
    const identity={id:ticket.id,order:ticket.order};
    remember(slug,ticket);
    pendingMessage('Verifying your payment','Submitting your payment request…');
    try {
      if(ticket.dcardDue && authorization!=='redeem-v1') throw new Error('dcard_unavailable');
      const consent=items ? (ticket.dcardDue ? {consent:authorization,dcardDue:ticket.dcardDue} : {previewConsent:true}) : {};
      const result=await request('submit',{...identity,items,...consent});
      show(slug,{...result,certificate:!!items});
    } catch (error) {
      if (error.message==='dcard_unavailable') {
        pendingMessage('DCard service unavailable','Refresh the order to check the current payment options. Contact support if you already submitted a code.');
        return;
      }
      if (['duplicate_certificate','invalid_certificate','invalid_items','invalid_amount'].includes(error.message)) {
        pendingMessage('Check your certificates','Check the format and remove duplicate codes. No certificates were activated.',()=>location.reload());
        return;
      }
      const retry=async()=>{
        try { show(slug,await request('status',identity)); }
        catch { unknown(); }
      };
      function unknown() {
        pendingMessage('Submission status unknown','Check the status before submitting again. Your request may already be in the queue.',retry);
      }
      unknown();
    }
  }
  async function resume(slug,order,phase) {
    let id;
    try { id=localStorage.getItem(cacheKey(slug,order)); } catch {}
    if (!id || ['cancelled','unpriced'].includes(phase)) return false;
    try {
      const receipt=await request('status',{id,order});
      if (!receipt.submitted || receipt.status==='EXPIRED' || receipt.status==='FAILED') return false;
      if (receipt.phase==='deposit' && ['final','paid','deposit_received'].includes(phase)) return false;
      if (phase==='paid' && receipt.status!=='PAID') return false;
      show(slug,receipt);
      return true;
    } catch {
      pendingMessage('Payment status unavailable','Please check again before making another payment.',()=>location.reload());
      return true;
    }
  }
  window.FormisVerification=Object.freeze({prepare,submit,resume,show});
})();
