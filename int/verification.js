(() => {
  'use strict';
  const { make, button, auth } = window.FPI;
  const date = value => new Date(value).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'});
  const money = (minor,currency) => (minor/100).toFixed(2)+' '+currency;
  const errors = {
    disabled:'Verification is disabled on this deployment.',
    check_bank_first:'Check the bank connection before enabling automatic verification.',
    forbidden:'You do not have access to this account.',
    bank_limit:'Wait at least 65 seconds between bank connection checks.',
    existing_webhook:'An existing or unknown bank webhook was left unchanged. Scheduled checks will continue.',
    registration_failed:'Monobank could not register the webhook. Check access to the public HTTPS endpoint.',
    account_or_currency_mismatch:'Check the account currency and the last four digits of the IBAN.',
    business_account_required:'FOP mode is selected. No matching FOP account was found.',
    personal_card_required:'Personal USD mode requires a supported USD card in your own profile.',
    ambiguous_account:'Several accounts match. Verification is paused until a single account matches.',
    unauthorized:'Your session has expired. Sign in again.',
    cannot_apply:'Check the amount and transaction ID. This request may have already been reviewed.',
    unconfigured:'This integration needs server configuration.',
    dcard_cloud:'Cloud browser unavailable. Check Browser Run permissions, then refresh.',
    dcard_busy:'A check or sign-in is in progress. Try again in a minute.',
    dcard_quota:'Browser time is limited today. Try again after the daily reset.',
    dcard_layout:'The DCard code field and Continue button were not found. No code was submitted.',
    dcard_sign_in:'Sign in again. Open the empty DCard code form in Live View before saving.',
    dcard_expired:'The login window closed. Refresh and start a new sign-in.',
    dcard_scheduler:'Check the verification schedule and shared secret in Supabase.',
    transaction_required:'Enter the transaction ID from the provider statement.'
  };

  window.VerificationAdmin = async function(view, alive) {
    const tenant = 'studio';
    view.lang = 'en';
    const notice = make('p','notice notice--error');
    notice.setAttribute('role','alert');
    notice.hidden = true;
    const panel = make('div','verification-admin');
    const reload = button('Refresh', 'btn btn--sm btn--ghost', () => run('dashboard'));
    const header = make('div','item__head');
    header.append(make('h2','view__title','Payment verification'),reload);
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
        if(alive()) draw(result);
      } catch(err) {
        notice.hidden=false;
        notice.textContent=errors[err.message] || 'Unable to update verification. Refresh to confirm the current status.';
      } finally {
        panel.inert=false;
        panel.removeAttribute('aria-busy');
        saving=false;
        reload.disabled=false;
      }
    }
    function draw({settings,capabilities:cap,jobs,today}) {
      const info=make('div','provider-grid');
      function service(name,status,detail) {
        const node=make('section','provider-box');
        node.append(make('p','hint',name),make('strong','',status),make('span','hint',detail));
        info.append(node);
        return node;
      }
      const connected=cap.bank && settings.bank_status==='Connected';
      const bank=service(cap.personalUsd ? 'Monobank · Personal USD' : 'Monobank · FOP',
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
      const gift=service('Donatov.net · DCard',dc.status,'Preview only. Codes are never redeemed.');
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
        cloud.append(link,make('p','hint','Browser Run → Live Sessions → Open. Sign in to Donatov and leave the DCard code field empty. Return here within 2 minutes.'));
        gift.append(button('Save session','link-btn',()=>run('dcard',{action:'save'})));
      }
      if(dc.ready || dc.login || dc.result) gift.append(button('Disconnect','link-btn',()=>{
        if(window.confirm('Forget the Donatov session and stop pending DCard checks?')) run('dcard',{action:'forget'});
      }));
      const controls=make('form','section verify-settings');
      const toggles={};
      function setting(key,label,ready) {
        const line=make('label','check');
        const input=make('input');
        input.type='checkbox';
        input.checked=!!settings[key];
        input.disabled=!ready&&!input.checked;
        line.append(input,make('span','',label+(ready?'':' · setup required')));
        toggles[key]=input;
        controls.append(line);
      }
      setting('enabled','Automatic bank verification',connected && cap.studioReady);
      setting('telegram','Telegram notifications',cap.telegram);
      setting('callbacks','Signed confirmation webhooks',cap.callbacks);
      const save=make('button','btn btn--sm','Save settings');
      save.type='submit';
      controls.append(save);
      controls.addEventListener('submit',event=>{
        event.preventDefault();
        run('settings',Object.fromEntries(Object.entries(toggles).map(([k,node])=>[k,node.checked])));
      });
      const history=make('section','items');
      history.append(make('h2','section__title','Verification history'));
      if(!jobs.length) history.append(make('p','hint','No payment requests yet.'));
      jobs.forEach(job=>history.append(historyItem(job,(dc.cards || []).filter(c=>c.job===job.id))));
      panel.replaceChildren(info,controls,history);
    }
    function historyItem(job,cards) {
      const card=make('article','item verify-record');
      const title=make('div','item__head');
      title.append(make('strong','mono',job.order),make('span','status',job.status.replaceAll('_',' ')));
      card.append(title,make('p','',job.method+' · '+job.phase+' · '+money(job.due,job.currency)),
        make('p','hint','Received '+money(job.received,job.currency)+' · '+date(job.time)));
      if(job.kind==='cert') {
        card.append(make('p','hint','No redemption or money received. Preview results can change.'));
        const labels={PREVIEW:'Face value shown',AMOUNT_MISMATCH:'Different face value',
          UNKNOWN:'Inconclusive · do not retry automatically',CHALLENGE:'Human verification required',
          USED:'Already used',INVALID:'Invalid code',EXPIRED:'Expired',SIGN_IN_REQUIRED:'Sign in again',
          LAYOUT_CHANGED:'Page changed',QUOTA:'Browser limit',CHECKING:'Checking',QUEUED:'Queued'};
        cards.forEach((item,i)=>{
          const amount=item.face==null?'':' · '+(item.face/100)+' DCoin';
          const expected=item.outcome==='AMOUNT_MISMATCH'?' (declared '+(item.claimed/100)+')':'';
          card.append(make('p','', 'DCard '+(i+1)+' · '+(labels[item.outcome]||'Not checked')+amount+expected));
        });
      }
      if(job.reason) card.append(make('p','hint',job.reason.replaceAll('_',' ')));
      const timeline=make('details');
      timeline.append(make('summary','','Activity · '+job.attempts+' check attempts'));
      for(const event of job.events || []) timeline.append(make('p','hint',
        date(event.at)+' · '+event.status.replaceAll('_',' ')+(event.reason?' · '+event.reason.replaceAll('_',' '):'')));
      for(const delivery of job.delivery || []) timeline.append(make('p','hint',
        delivery.channel+' · '+(delivery.sent?'Delivered':delivery.error||'Queued')));
      card.append(timeline);
      if(['PAID','FAILED','PROCESSING'].includes(job.status)) return card;
      const actions=make('div','form__actions');
      const review=(action,fields={})=>run('review',{id:job.id,action,...fields});
      if(job.source) {
        if(tenant==='studio') actions.append(button('Retry order sync','btn btn--sm btn--ghost',()=>review('sync')));
        actions.append(button('Close after review','btn btn--sm btn--ghost',()=>{
          if(window.confirm('Have you reconciled the order and the funds separately? This closes the case without updating the order or releasing the transfer ID.')) review('close');
        }));
        card.append(actions);
        return card;
      }
      if(job.bank && Date.parse(job.expiresAt)>Date.now()) actions.append(
        button('Recheck statement','btn btn--sm btn--ghost',()=>review('retry')));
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
        actions.append(button('Review payment','btn btn--sm',()=>{confirm.hidden=!confirm.hidden;}));
      }
      actions.append(button('Reject','btn btn--ghost btn--sm',()=>{
        if(window.confirm('Reject this request and leave the order unpaid?')) review('reject');
      }));
      card.append(actions,confirm);
      return card;
    }
    await run('dashboard');
  };
})();
