(() => {
  'use strict';
  const { make, button, auth, t, locale, lang } = window.FPI;
  const date = value => new Date(value).toLocaleString(locale,{dateStyle:'medium',timeStyle:'short'});
  const money = (minor,currency) => (minor/100).toFixed(2)+' '+currency;
  const bankReasons = {
    missing_reference:'An incoming transfer has no payment code. Verify who sent it before linking it.',
    multiple_transfers:'Several transfers have the same amount. Check the bank statement manually.',
    possible_hold:'mono returned hold=true for a transfer of this amount without a comment. It has not been linked to the order.',
    multiple_holds:'Several transfers match this amount without a comment. All have hold=true. No transfer was linked.',
    mixed_hold:'Matching entries have both hold=true and hold=false. The amount alone cannot identify the payment.',
    no_matching_transfer:'No matching transfer in the statement for this payment window.',
    reference_found:'A transfer has this payment code. Check the statement before taking further action.',
    transfer_reserved:'This transfer is already linked to a payment.',
    amount_matched:'Automatically matched by exact UAH amount and transfer time.',
    hold_matched:'Matched by exact amount and time while mono reported hold=true. Check any later reversal manually.',
    amount_order_conflict:'Another order could match this transfer. Verify the sender before linking it.',
    amount_outside_window:'The transfer was more than 15 minutes from the payment request. Check it manually.',
    bank_hold:'mono reported hold=true. This transfer was not automatically confirmed.',
    bank_cooldown:'Statement requests are spaced 65 seconds apart. Active checks will resume automatically.',
    daily_limit:'Daily statement limit reached.',
    rejected:'Rejected by an administrator. The order was not marked as paid.',
    operator_retry:'Recheck requested by an administrator.',
    operator_matched:'An administrator linked a transfer from the bank statement.',
    statement_truncated:'Incomplete bank statement. Review it manually.',
    order_changed:'The order changed. Check its price and payment stage in the spreadsheet.'
  };
  const explain=reason=>t(bankReasons[reason] || reason.replaceAll('_',' '));
  const errors = {
    ...bankReasons,
    candidate_expired:'The selection expired or changed. Find the transfer again.',
    bank_unavailable:'The bank statement is unavailable. Try again later.',
    disabled:'Verification is disabled on this deployment.',
    check_bank_first:'Check the bank connection before enabling automatic verification.',
    forbidden:'You do not have access to this account.',
    bank_limit:'Wait at least 65 seconds between bank connection checks.',
    existing_webhook:'An existing or unknown bank webhook was left unchanged. Scheduled checks will continue.',
    registration_failed:'Monobank could not register the webhook. Check access to the public HTTPS endpoint.',
    account_or_currency_mismatch:'Check the account currency and the last four digits of the IBAN.',
    business_account_required:'FOP mode is selected. No matching FOP account was found.',
    personal_card_required:'Select a personal card with the configured currency in your own profile.',
    ambiguous_account:'Several accounts match. Verification is paused until a single account matches.',
    unauthorized:'Your session has expired. Sign in again.',
    cannot_apply:'Check the amount and transaction ID. This request may have already been reviewed.',
    unconfigured:'This integration needs server configuration.',
    dcard_cloud:'Cloud browser unavailable. Check Browser Run permissions, then refresh.',
    dcard_busy:'A check or sign-in is in progress. Try again in a minute.',
    dcard_activating:'Activation already started. Wait for the result before disconnecting.',
    dcard_quota:'Browser time is limited today. Try again after the daily reset.',
    dcard_layout:'No unique DCard field found. Open the card code form in the same Live View and click Save session again.',
    dcard_clear_field:'Clear the DCard field. Leave the grey example in place, then click Save session again.',
    dcard_tabs:'Keep only one DCard activation tab open in Live View, then click Save session again.',
    dcard_challenge:'Complete the security check yourself in the same Live View, then click Save session again.',
    dcard_sign_in:'Finish signing in and open DCard → Activate in the same Live View. Leave the code field empty and click Save session again.',
    dcard_expired:'The login window closed. Refresh and start a new sign-in.',
    dcard_scheduler:'Check the verification schedule and shared secret in Supabase.',
    transaction_required:'Enter the transaction ID from the provider statement.'
  };

  window.VerificationAdmin = async function(view, alive) {
    const tenant = 'studio';
    view.lang = lang;
    const notice = make('p','notice notice--error');
    notice.setAttribute('role','alert');
    notice.hidden = true;
    const panel = make('div','verification-admin');
    const reload = button(t('Refresh'), 'btn btn--sm btn--ghost', () => run('dashboard'));
    const header = make('div','item__head');
    header.append(make('h2','view__title',t('Payment verification')),reload);
    view.replaceChildren(header,notice,panel);
    let saving=false;
    async function run(op, args={}) {
      if (saving || !alive()) return;
      saving=true;
      panel.inert=true;
      reload.disabled=true;
      notice.hidden=true;
      notice.className='notice notice--error';
      notice.setAttribute('role','alert');
      panel.setAttribute('aria-busy','true');
      try {
        const token=await auth.accessToken();
        const res=await fetch('/api/verify',{
          method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(op==='dcard'?45000:22000),
          headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
          body:JSON.stringify({op,tenant,...args})
        });
        if([404,405].includes(res.status)) throw new Error('disabled');
        const result=await res.json();
        if(!res.ok) throw new Error(result.error);
        if(op==='registerWebhook' && result.registered) {
          notice.className='notice notice--ok';
          notice.setAttribute('role','status');
          notice.textContent='Monobank notifications are connected.';
          notice.hidden=false;
          return;
        }
        if(alive()) draw(result,args.id);
      } catch(err) {
        notice.hidden=false;
        notice.textContent=t(errors[err.message] || 'Unable to update verification. Refresh to confirm the current status.');
        notice.scrollIntoView({block:'nearest'});
      } finally {
        panel.inert=false;
        panel.removeAttribute('aria-busy');
        saving=false;
        reload.disabled=false;
      }
    }
    function draw({settings,capabilities:cap,jobs,today,search,inspection},selected) {
      const info=make('div','provider-grid');
      function service(name,status,detail) {
        const node=make('section','provider-box');
        node.append(make('p','hint',name),make('strong','',status),make('span','hint',detail));
        info.append(node);
        return node;
      }
      const connected=cap.bank && settings.bank_status==='Connected';
      const type=cap.accountType==='personal' || cap.personalUsd ? 'Personal' : 'FOP';
      const currency=cap.bankCurrency || (cap.personalUsd?'USD':'');
      const bank=service(('Monobank · '+type+' '+currency).trim(),
        cap.bank ? settings.bank_status.replaceAll('_',' ') : 'Not configured',
        settings.checked_at?'Checked '+date(settings.checked_at):'No connection check yet');
      if (errors[settings.bank_status]) bank.append(make('p','hint',errors[settings.bank_status]));
      if (connected) {
        const state=cap.automaticActive ? 'Automatic checks active' : !settings.enabled
          ? 'Enable automatic bank verification and save settings.'
          : 'Card payments paused. Check the scheduler, CRON_SECRET and daily limit, then refresh.';
        bank.append(make('p','hint',state));
      }
      bank.append(make('span','hint',today+' / '+cap.dailyLimit+' daily statement checks'));
      if (cap.bank) bank.append(button('Check connection','link-btn',()=>run('probe')));
      if (cap.bank && cap.studioReady && settings.bank_status==='Connected') {
        bank.append(button('Connect bank webhook','link-btn',()=>{
          if (window.confirm('Connect Monobank notifications to this site? Existing webhooks will be left unchanged.')) {
            run('registerWebhook',{confirm:true});
          }
        }));
      }
      const dc=typeof cap.dcard==='object' && cap.dcard || {status:'Update the verification API'};
      const gift=service('Donatov.net · DCard',dc.status,dc.redeem
        ? 'New RUB orders only. Cards are redeemed into the signed-in wallet after customer consent. 1 RUB = 1 DCoin.'
        : dc.enabled ? 'Preview only. Codes are never redeemed.' : 'DCard service paused.');
      const cloud=service('Cloudflare Browser Run',dc.login?'Waiting for sign-in':dc.ready?'On demand':'Idle',
        (dc.seconds || 0)+' / 550 s reserved by FORMIS today');
      if(dc.status==='Setup required') {
        for(const message of dc.issues || ['Update the verification API to see missing settings.'])
          gift.append(make('p','hint',message));
        gift.append(make('p','hint','Save changes in Vercel → Production, redeploy, then click Refresh.'));
      } else if(dc.status==='Check DCard migration') {
        gift.append(make('p','hint','Check that supabase/dcard.sql ran in the project used by this deployment.'));
      } else if(dc.status==='Scheduler paused') {
        gift.append(make('p','hint',errors.dcard_scheduler));
      }
      if(!dc.login && !dc.linked && !dc.ready) {
        const start=button('Start sign-in','link-btn',()=>run('dcard',{action:'start'}));
        start.disabled=!dc.enabled || (dc.seconds || 0)+180>550;
        gift.append(start);
      }
      if(dc.enabled && !dc.login && !dc.linked && (dc.seconds || 0)+180>550)
        gift.append(make('p','hint','Sign-in will be available after the daily reset at 00:00 UTC.'));
      if(dc.login) {
        const link=make('a','link-btn','Open Cloudflare');
        link.href='https://dash.cloudflare.com/';
        link.target='_blank';
        link.rel='noopener noreferrer';
        cloud.append(link,make('p','hint','Browser Run → Live Sessions → Open. Sign in, open DCard → Activate and leave the code field empty. Do not click Continue. Return here within 2 minutes.'));
        gift.append(button('Save session','link-btn',()=>run('dcard',{action:'save'})));
      }
      if(dc.ready || dc.login || dc.result) gift.append(button('Disconnect','link-btn',()=>{
        if(window.confirm('Forget the Donatov session and stop pending DCard checks?')) run('dcard',{action:'forget'});
      }));
      const controls=make('form','section verify-settings');
      const toggles={};
      function setting(key,label,ready,checked=!!settings[key]) {
        const line=make('label','check');
        const input=make('input');
        input.type='checkbox';
        input.checked=checked;
        input.disabled=!ready&&!input.checked;
        line.append(input,make('span','',label+(ready?'':' · setup required')));
        toggles[key]=input;
        controls.append(line);
      }
      setting('enabled',t('Automatic bank verification'),connected && cap.studioReady);
      if(currency==='UAH' && Object.hasOwn(settings,'amount_auto_from')) {
        setting('amountAuto',t('Auto-confirm UAH transfers without a comment'),connected && cap.studioReady,
          !!settings.amount_auto_from);
        controls.append(make('p','hint',t('New payments only. One order and one transfer must match within 15 minutes of “I have paid”. An unrelated transfer for the same amount could be credited.')));
        if(Object.hasOwn(settings,'hold_auto_from')) {
          setting('holdAuto',t('Accept matching UAH transfers with hold=true'),connected && cap.studioReady,
            !!settings.hold_auto_from);
          controls.append(make('p','hint',t('New requests only. An exact match can be confirmed before hold clears. A later reversal will not reopen the order.')));
        }
        const sync=()=>{
          toggles.amountAuto.disabled=!connected || !cap.studioReady || !toggles.enabled.checked;
          if(toggles.amountAuto.disabled) toggles.amountAuto.checked=false;
          if(toggles.holdAuto) {
            toggles.holdAuto.disabled=!toggles.amountAuto.checked;
            if(toggles.holdAuto.disabled) toggles.holdAuto.checked=false;
          }
        };
        toggles.enabled.addEventListener('change',sync);
        toggles.amountAuto.addEventListener('change',sync);
        sync();
      }
      setting('telegram','Telegram notifications',cap.telegram);
      setting('callbacks','Signed confirmation webhooks',cap.callbacks);
      const save=make('button','btn btn--sm',t('Save settings'));
      save.type='submit';
      controls.append(save);
      controls.addEventListener('submit',event=>{
        event.preventDefault();
        run('settings',Object.fromEntries(Object.entries(toggles).map(([k,node])=>[k,node.checked])));
      });
      const history=make('section','items');
      history.append(make('h2','section__title',t('Verification history')));
      if(!jobs.length) history.append(make('p','hint','No payment requests yet.'));
      jobs.forEach(job=>history.append(historyItem(job,(dc.cards || []).filter(c=>c.job===job.id),
        job.id===selected ? search : null,job.id===selected ? inspection : null)));
      panel.replaceChildren(info,controls,history);
    }
    function historyItem(job,cards,search,inspection) {
      const card=make('article','item verify-record');
      const title=make('div','item__head');
      title.append(make('strong','mono',job.order),make('span','status',job.status.replaceAll('_',' ')));
      card.append(title,make('p','',job.method+' · '+job.phase+' · '+money(job.due,job.currency)),
        make('p','hint',(job.dcardDue ? 'Credited '+job.dcardReceived/100+' of '+job.dcardDue/100+' DCoin'
          : t('Linked to order')+' '+money(job.received,job.currency))+' · '+date(job.time)));
      if(job.kind==='cert') {
        if(!job.dcardDue) card.append(make('p','hint','Preview only. No redemption or money received.'));
        if(job.dcardDue && job.status==='MANUAL_REVIEW')
          card.append(make('p','hint','Check the wallet history before resolving this case. Never submit these codes again.'));
        const labels={PREVIEW:'Face value shown',AMOUNT_MISMATCH:'Different face value',
          REDEEMED:'Redeemed',ORDER_CHANGED:'Order changed before activation',
          WALLET_UNAVAILABLE:'Could not read the wallet. Activation skipped',
          UNKNOWN:'Inconclusive · do not retry automatically',CHALLENGE:'Human verification required',
          USED:'Already used',INVALID:'Invalid code',EXPIRED:'Expired',SIGN_IN_REQUIRED:'Sign in again',
          LAYOUT_CHANGED:'Page changed',QUOTA:'Browser limit',CHECKING:'Checking',QUEUED:'Queued'};
        cards.forEach((item,i)=>{
          const amount=item.face==null?'':' · '+(item.face/100)+' DCoin';
          const expected=item.outcome==='AMOUNT_MISMATCH'?' (declared '+(item.claimed/100)+')':'';
          const balance=item.before==null?'':' · Wallet '+item.before/100+' → '+(item.after==null?'?':item.after/100)+' DCoin';
          card.append(make('p','', 'DCard '+(i+1)+' · '+(labels[item.outcome]||'Not checked')+amount+expected+balance));
        });
      }
      if(job.bank) card.append(make('p','hint',t('Expected payment code')+' · '+job.reference));
      if(job.exchange) card.append(make('p','hint',money(job.exchange.usdDue,'USD')+' · '+t('NBU rate on {date} · 1 USD = {rate} UAH',{
        date:job.exchange.day,rate:job.exchange.rate.toLocaleString(locale,{minimumFractionDigits:4,maximumFractionDigits:4})
      })));
      if(job.reason && !(job.status==='VERIFYING' && (job.candidate || search)))
        card.append(make('p','hint',job.reason==='missing_reference' ? t(errors.candidate_expired) : explain(job.reason)));
      const timeline=make('details');
      timeline.append(make('summary','',t('Activity · processing attempts: {count}',{count:job.attempts})));
      for(const event of job.events || []) timeline.append(make('p','hint',
        date(event.at)+' · '+event.status.replaceAll('_',' ')+(event.reason?' · '+explain(event.reason):'')));
      for(const delivery of job.delivery || []) timeline.append(make('p','hint',
        delivery.channel+' · '+(delivery.sent?'Delivered':delivery.error||'Queued')));
      card.append(timeline);
      const actions=make('div','form__actions');
      const review=(action,fields={})=>run('review',{id:job.id,action,...fields});
      const amountReview=job.status==='MANUAL_REVIEW' && !job.source &&
        ['amount_order_conflict','amount_outside_window','multiple_transfers','transfer_reserved'].includes(job.reason);
      if(job.bank && job.kind==='card' && !job.received && (amountReview || ['VERIFYING','EXPIRED'].includes(job.status) ||
          (job.status==='FAILED' && job.source==='rejected'))) {
        if(job.candidate) {
          const at=new Date(job.candidate.time*1000).toLocaleString(locale,{dateStyle:'medium',timeStyle:'medium'});
          const amount=money(job.due,job.currency);
          const box=make('section','provider-box');
          box.append(make('strong','',amount+' · '+at),make('p','hint',explain('missing_reference')),
            button(t('Link transfer'),'btn btn--sm',()=>{
              if(window.confirm(t('Did you verify the sender and time in your bank? Link {amount} from {at} to order {order} and confirm this payment?',{amount,at,order:job.order})))
                review('match',{candidate:job.candidate.id});
            }));
          card.append(box);
        } else {
          if(search) card.append(make('p','notice',explain(search)));
          if(inspection?.entries?.length) {
            const at=seconds=>new Date(seconds*1000).toLocaleString(locale,{
              timeZone:'Europe/Kyiv',dateStyle:'short',timeStyle:'medium',hourCycle:'h23'
            });
            const box=make('section','provider-box');
            box.append(make('strong','',t('Matching entries without a comment')+' · '+inspection.entries.length),
              make('p','hint',t('Statement window (Kyiv time)')+' · '+at(inspection.from)+' – '+at(inspection.to)));
            for(const entry of inspection.entries) {
              box.append(make('p','',at(entry.time)+' · '+money(job.due,job.currency)+' · hold='+entry.hold));
            }
            box.append(make('p','hint',t('This search does not confirm payment. An amount match does not identify the sender.')));
            card.append(box);
          }
          actions.append(button(t('Find transfer without code'),'btn btn--sm btn--ghost',()=>review('find')));
        }
      }
      if(['PAID','FAILED','PROCESSING'].includes(job.status) || (job.dcardDue && job.status==='VERIFYING')) {
        if(actions.childElementCount) card.append(actions);
        return card;
      }
      if(job.source) {
        if(tenant==='studio') actions.append(button('Retry order sync','btn btn--sm btn--ghost',()=>review('sync')));
        actions.append(button('Close after review','btn btn--sm btn--ghost',()=>{
          if(window.confirm('Have you reconciled the order and the funds separately? This closes the case without updating the order or releasing the transfer ID.')) review('close');
        }));
        card.append(actions);
        return card;
      }
      if(job.bank && Date.parse(job.expiresAt)>Date.now()) actions.append(
        button(t('Recheck statement'),'btn btn--sm btn--ghost',()=>review('retry')));
      const confirm=make('form','section');
      confirm.hidden=true;
      if(job.kind!=='cert') {
        const tx=make('input','input');
        tx.placeholder='Provider transaction ID';
        tx.maxLength=160;
        tx.required=true;
        tx.autocomplete='off';
        const amount=make('input','input');
        amount.inputMode='decimal';
        amount.placeholder='Total received in '+job.currency;
        amount.required=true;
        for (const field of [tx,amount]) field.setAttribute('aria-label',field.placeholder);
        const apply=make('button','btn btn--sm','Confirm receipt');
        apply.type='submit';
        confirm.append(make('p','hint','Only confirm after independently checking the provider statement. For a partial payment, enter the last transfer ID and the total received.'),tx,amount,apply);
        confirm.addEventListener('submit',event=>{
          event.preventDefault();
          if(window.confirm('Confirm receipt of '+money(job.due,job.currency)+' for order '+job.order+'?'))
            review('confirm',{transaction:tx.value.trim(),amount:amount.value.trim().replace(',','.')});
        });
        actions.append(button(t('Review payment'),'btn btn--sm',()=>{confirm.hidden=!confirm.hidden;}));
      }
      actions.append(button(job.dcardDue?'Close after review':t('Reject'),'btn btn--ghost btn--sm',()=>{
        if(window.confirm(job.dcardDue ? 'Have you checked the wallet and resolved any partial or uncertain credit? Closing leaves the order unpaid and does not reverse activations.' :
          t('Reject this request and leave the order unpaid?'))) review('reject');
      }));
      card.append(actions,confirm);
      return card;
    }
    await run('dashboard');
  };
})();
