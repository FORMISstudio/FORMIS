import { allowsCountry, binding, bridge, cents, checkAccount, studioConnection, equal, mac, monoGet, nbuUsdRate, notify,
  Problem, reconcile, requireThat, sealItems, txHash, validTransactionId } from './_lib/providers.mjs';
import { dcardPanel, dcardReady, manageDcard, checkNextDcard, redeemEnabled } from './_lib/dcard.mjs';

const orderPattern = /^[A-Z0-9][A-Z0-9-]{2,31}$/;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const reply = (body, status=200) => Response.json(body, { status,
  headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'} });
const allow = value => requireThat(value, 'not_available', 404);
const isTrue = value => value === true;

async function readBody(request) {
  const reader=request.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  let length=0;
  const chunks=[];
  for(;;) {
    const {done,value}=await reader.read();
    if(done) break;
    length+=value.length;
    requireThat(length<=16384,'too_large',413);
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
function parse(raw) {
  try { return JSON.parse(raw.toString('utf8')); }
  catch { throw new Problem('invalid_json'); }
}

function database(env,http) {
  requireThat(/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(env.SUPABASE_URL) &&
    env.SUPABASE_SERVICE_ROLE_KEY && env.MATCH_KEY?.length>=32,'unconfigured',503);
  const headers={apikey:env.SUPABASE_SERVICE_ROLE_KEY,'Content-Type':'application/json'};
  if (!headers.apikey.startsWith('sb_secret_')) headers.Authorization='Bearer '+headers.apikey;
  async function call(path,opts) {
    const res=await http(env.SUPABASE_URL+path,{redirect:'error',signal:AbortSignal.timeout(6000),...opts});
    requireThat(res.ok, res.status===401?'unauthorized':'database_unavailable',res.status===401?401:503);
    return res.json();
  }
  return {
    rpc:(op,a={})=>call('/rest/v1/rpc/formis_verify',{headers,method:'POST',body:JSON.stringify({op,a})}),
    dcard:(op,a)=>call('/rest/v1/rpc/formis_dcard',{headers,method:'POST',body:JSON.stringify({op,a})}),
    studioActive:(bank,proof)=>call('/rest/v1/rpc/formis_studio_ready',{
      headers,method:'POST',body:JSON.stringify({expected_binding:bank,proof})
    }),
    async user(token) {
      requireThat(/^Bearer [A-Za-z0-9._-]{32,6000}$/.test(token||''),'unauthorized',401);
      const profile=await call('/auth/v1/user',{headers:{...headers,Authorization:token}});
      requireThat(uuid.test(profile?.id),'unauthorized',401);
      return profile.id;
    }
  };
}

async function automaticReady(ctx,bank) {
  if(!bank || (ctx.env.CRON_SECRET || '').length<32 || dailyLimit(ctx.map.studio)===0) return false;
  // The readiness function is installed by the private activation script.
  try { return await ctx.studioActive(bank,mac(ctx.env.CRON_SECRET,'ready/'+bank))===true; }
  catch { return false; }
}

async function prepare(a, ctx) {
  const {rpc,env,http,map}=ctx;
  const {order,slug,country,method}=a;
  requireThat(slug===null,'int_locked',403);
  requireThat(typeof order==='string' && typeof country==='string' && typeof method==='string' &&
    orderPattern.test(order) && /^[A-Z]{2}$/.test(country) && /^[a-zA-Z0-9_-]{1,40}$/.test(method));
  allow(country!=='RU' || method!=='card');
  const selection={order,slug,country,method};
  const quote=(await bridge('quote',selection,env,http)).quote;
  allow(quote?.tenant==='studio' && ['full','deposit','final'].includes(quote.phase));
  if (quote.kind==='cert') {
    if(method!=='cert' || !await dcardReady(ctx)) return {certificateHold:true};
    if(redeemEnabled(env)) {
      if(quote.currency!=='RUB' || quote.dcardDue!==quote.due || !Number.isSafeInteger(quote.dcardDue)
        || quote.dcardDue<=0 || quote.dcardDue>999999999999)
        return {certificateHold:true};
    } else delete quote.dcardDue;
  }
  requireThat(Number.isSafeInteger(quote.due) && quote.due>0 && quote.phase===a.phase &&
    quote.currency===a.currency && quote.due===cents(a.due),'quote_changed',409);
  const cfg=map[quote.tenant];
  const convert=quote.kind==='card' && method==='card' && cfg?.currency==='UAH' && quote.currency==='USD';
  const bank=quote.kind==='card' && cfg?.method===method && (cfg.currency===quote.currency || convert) &&
    allowsCountry(cfg,country)
    ? binding(cfg,env) : null;
  if (method==='card' && !await automaticReady(ctx,bank)) return {bankUnavailable:true};
  const args={...selection,quote,tenant:quote.tenant,binding:bank};
  // Old checkouts display the list price as the transfer amount. Fail closed until refreshed.
  if(convert) requireThat(a.uahQuote===true,'quote_changed',409);
  let receipt=await rpc(convert?'prepare_uah':'prepare',args);
  if(convert && receipt?.rateDay) {
    const day=receipt.rateDay;
    const rate=await nbuUsdRate(day,http);
    receipt=await rpc('prepare_uah',{...args,day,rate});
  }
  allow(receipt);
  if(convert && !receipt.submitted)
    requireThat(receipt.currency==='UAH' && receipt.exchange?.usdDue===quote.due &&
      Number.isSafeInteger(receipt.due) && receipt.due>0,'rate_unavailable',503);
  if(!receipt.submitted && quote.kind==='cert' && redeemEnabled(env) && receipt.dcardDue!==quote.dcardDue)
    return {certificateHold:true};
  return receipt;
}

// Monobank settles the UAH amount. Apps Script still validates the original USD instalment.
function orderAmount(j) {
  if(j.usd_due==null) return {currency:j.currency,due:j.due};
  requireThat(j.kind==='card' && j.currency==='UAH' && j.nbu_rate>0 && j.nbu_day &&
    Number.isSafeInteger(j.usd_due) && j.usd_due>0,'order_changed',409);
  return {currency:'USD',due:j.usd_due};
}

async function admin(a,request,ctx) {
  const {rpc,env,map,http}=ctx;
  const tenant=a.tenant;
  requireThat(tenant==='studio','int_locked',403);
  const actor=await ctx.user(request.headers.get('authorization'));
  const scope={tenant,actor};
  let data=await rpc('dashboard',scope);
  requireThat(data,'forbidden',403);
  const cfg=map.studio;
  let bank=binding(cfg,env);
  const configured=!!(cfg.selector || bank);
  const studioReady=!!(env.STUDIO_BRIDGE_URL && env.STUDIO_BRIDGE_SECRET?.length>=32);
  const telegram=Boolean(cfg.telegramChatId && env.TELEGRAM_BOT_TOKEN);
  const callbacks=Boolean(cfg.webhook && cfg.webhookSecret?.length>=32);
  let search,inspection;
  if(a.op==='dcard') {
    await manageDcard(ctx,actor,a.action);
  } else if(a.op==='probe' || a.op==='registerWebhook') {
    requireThat(configured,'unconfigured',409);
    requireThat(await ctx.limit('probe/studio',1,65),'bank_limit',429);
    if(a.op==='registerWebhook') {
      requireThat(studioReady && bank && data.settings.bank_status==='Connected' && a.confirm===true,'check_bank_first',409);
      const account=await checkAccount(cfg,env,http);
      requireThat(account.id===cfg.account,'account_or_currency_mismatch',409);
      const origin=new URL(env.FORMIS_ORIGIN);
      requireThat(origin.protocol==='https:' && origin.origin===env.FORMIS_ORIGIN,'unconfigured',409);
      const webHookUrl=origin.origin+'/api/verify?mono=1';
      if(account.webhook!==webHookUrl) {
        requireThat(account.webhook==='' || account.webhook===null,'existing_webhook',409);
        const r=await http('https://api.monobank.ua/personal/webhook',{
          method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
          headers:{'X-Token':cfg.token,'Content-Type':'application/json'},body:JSON.stringify({webHookUrl})
        });
        requireThat(r.status===200,'registration_failed',503);
      }
      return {registered:true};
    }
    let message='Connected';
    try {
      const account=await checkAccount(cfg,env,http);
      cfg.account=account.id;
      bank=binding(cfg,env);
    } catch(e){ message=e instanceof Problem ? e.message : 'bank_unavailable'; }
    data=await rpc('probe',{...scope,message,binding:bank,account:cfg.account,selector:cfg.selector});
  } else if(a.op==='settings') {
    if(a.enabled)
      requireThat(studioReady && bank && data.settings.bank_status==='Connected' &&
        (data.settings.enabled || Date.parse(data.settings.checked_at)>Date.now()-3600000),'check_bank_first',409);
    requireThat((!a.telegram || telegram) && (!a.callbacks || callbacks),'unconfigured',409);
    const args={...scope,enabled:isTrue(a.enabled),telegram:isTrue(a.telegram),callbacks:isTrue(a.callbacks)};
    if(a.amountAuto!==undefined) {
      requireThat(typeof a.amountAuto==='boolean' && Object.hasOwn(data.settings,'amount_auto_from'),'unconfigured',409);
      if(a.amountAuto) requireThat(args.enabled && bank && cfg.currency==='UAH','check_bank_first',409);
      args.amountAuto=a.amountAuto;
      args.binding=bank;
    }
    if(a.holdAuto!==undefined) {
      requireThat(typeof a.holdAuto==='boolean' && Object.hasOwn(data.settings,'hold_auto_from'),'unconfigured',409);
      if(a.holdAuto) requireThat(args.amountAuto===true && cfg.currency==='UAH','check_bank_first',409);
      args.holdAuto=a.holdAuto;
    }
    data=await rpc('settings',args);
  } else if(a.op==='review') {
    requireThat(uuid.test(a.id) && ['retry','confirm','reject','sync','close','find','match'].includes(a.action));
    const args={...scope,action:a.action,id:a.id};
    if (a.action==='find' || a.action==='match') {
      requireThat(bank && studioReady,'check_bank_first',409);
      args.binding=bank;
      const j=await rpc('review',{...args,action:'inspect'});
      requireThat(j?.binding===bank && allowsCountry(cfg,j.country),'cannot_apply',409);
      args.snapshot=j.updated_at;
      if (a.action==='find') {
        const match=await readStatement(j,ctx,{inspect:true});
        inspection=match.inspection;
        args.candidate=match.candidate;
        search=match.hint || match.reason || (match.pending ? 'bank_hold' : 'reference_found');
      } else {
        requireThat(uuid.test(a.candidate) && a.candidate===j.bank_candidate?.id &&
          Date.parse(j.bank_candidate.until)>Date.now(),'candidate_expired',409);
        args.candidate=a.candidate;
        const {quote}=await bridge('quote',{order:j.number,slug:null,method:j.method,country:j.country},env,http);
        const source=orderAmount(j);
        requireThat(quote?.tenant===tenant && quote.key===j.order_key && quote.version===j.version &&
          quote.kind===j.kind && quote.phase===j.phase && quote.currency===source.currency &&
          quote.due===source.due,'order_changed',409);
      }
    } else if (a.action==='confirm') {
      requireThat(validTransactionId(a.transaction) && a.transaction.length>=3,'transaction_required');
      args.hash=txHash(a.transaction,env);
      args.amount=cents(a.amount);
    }
    const result=await rpc('review',args);
    requireThat(result?.ok,'cannot_apply',409);
    if (search==='missing_reference' && !result.found) search='transfer_reserved';
    data=await rpc('dashboard',scope);
  }
  allow(data);
  if (!bank && data.settings.bank_status==='Connected') {
    data.settings.bank_status='Check connection';
    data.settings.enabled=false;
  }
  const automaticActive=studioReady && data.settings.enabled && await automaticReady(ctx,bank);
  const dcard=await dcardPanel(ctx,actor);
  return {...data,search,inspection,capabilities:{bank:configured,personalUsd:cfg.accountType==='personal' && cfg.currency==='USD',
    accountType:cfg.accountType,bankCurrency:configured?cfg.currency:null,telegram,callbacks,studioReady,automaticActive,
    dailyLimit:dailyLimit(cfg),dcard}};
}

function dailyLimit(cfg) {
  return Number.isInteger(cfg?.dailyLimit) ? Math.min(240,Math.max(0,cfg.dailyLimit)) : 100;
}

// Scheduled and operator checks share the same account, time bounds and limits.
async function readStatement(j,ctx,options) {
  const cfg=ctx.map.studio;
  const until=Math.min(Date.now(),Date.parse(j.expires_at),
    j.status==='FAILED' ? Date.parse(j.updated_at) : Infinity);
  const from=Math.floor(Date.parse(j.created_at)/1000), to=Math.floor(until/1000);
  requireThat(from<to && await ctx.limit('statement/'+j.binding,1,65),'bank_cooldown',429);
  requireThat(await ctx.rpc('budget',{tenant:j.tenant,max:dailyLimit(cfg)}),'daily_limit',429);
  const rows=await monoGet('/personal/statement/'+cfg.account+'/'+from+'/'+to,cfg,ctx.env,ctx.http);
  return reconcile(rows,j,ctx.env,until,options);
}

async function bankEvent(body, ctx) {
  const {map,rpc}=ctx;
  const incoming=body?.data;
  requireThat(body?.type==='StatementItem' && typeof incoming?.account==='string','invalid_event');
  if (!map.studio.account || incoming.account!==map.studio.account || !(incoming.statementItem?.amount>0)) return {ok:true};
  if(await ctx.limit('wake/studio',1,60)) await rpc('wake',{tenant:'studio'});
  return {ok:true};
}

export async function processJob(j,ctx) {
  requireThat(j.tenant==='studio','int_locked',403);
  const {map,rpc,env,http}=ctx;
  const cfg=map[j.tenant];
  const scope={id:j.id,lease:j.lease};
  const defer=(status,reason,delay=120)=>rpc('defer',{...scope,status,reason,delay});
  const manual=reason=>defer('MANUAL_REVIEW',reason);
  try {
    if(j.status!=='PROCESSING') {
      if(!j.enabled || !j.binding || binding(cfg,env)!==j.binding) return manual('binding_changed');
      if(Date.parse(j.expires_at)<=Date.now()) return defer(j.received?'MANUAL_REVIEW':'EXPIRED','window_closed');
      if (!allowsCountry(cfg,j.country)) return manual('country_review');
      const match=await readStatement(j,ctx,{allowHold:j.hold_enabled===true});
      if(match.pending) return defer(j.status,'bank_hold');
      j=await rpc('record',{...scope,...match});
      if(!j || j.status!=='PROCESSING') return;
    }
    if(j.decision==='bank' && (j.enabled===false || binding(cfg,env)!==j.binding)) return manual('binding_changed');
    let applied;
    if(j.tenant==='studio') {
      const credit={};
      if(j.kind==='cert') {
        requireThat(j.decision==='dcard' && j.dcard_consent_at && j.dcard_due>0 &&
          j.dcard_received===j.dcard_due && j.received===0,'studio_unconfirmed',409);
        credit.dcardReceived=j.dcard_received;
      }
      const result=await bridge('apply',{order:j.number,key:j.order_key,id:j.id,version:j.version,
        ...orderAmount(j),phase:j.phase,method:j.method,country:j.country,...credit},env,http);
      requireThat(result.applied===j.id,'studio_unconfirmed',409);
      applied=result.applied;
    }
    await rpc('commit',{...scope,applied});
  } catch(e) {
    const reason=e instanceof Problem ? e.message : 'provider_unavailable';
    if(reason==='bank_cooldown') return defer(j.status,reason,70);
    if(['bank_access_revoked','daily_limit','order_changed','studio_unconfigured','studio_unconfirmed'].includes(reason) ||
        j.attempts>=10 || Date.parse(j.expires_at)<=Date.now()) return manual(reason);
    return defer(j.status,reason,Math.min(1800,90*j.attempts));
  }
}

async function drain(ctx) {
  const j=await ctx.rpc('claim');
  if(j) await processJob(j,ctx);
  else await checkNextDcard(ctx);
  const event=await ctx.rpc('delivery');
  if(event?.tenant==='studio') {
    let error;
    try { await notify(event,ctx.map[event.tenant],ctx.env,ctx.http); }
    catch { error='delivery_failed'; }
    await ctx.rpc('delivered',{id:event.id,attempt:event.attempts,error});
  }
  return {ok:true};
}

export function createApi(env, http=fetch, db=database) {
  return async function handle(request) {
    try {
      const url=new URL(request.url);
      const mono=url.searchParams.get('mono')==='1';
      if(request.method==='GET' && !mono) return reply({
        enabled:env.VERIFICATION_ENABLED==='true',
        studio:!!(env.STUDIO_BRIDGE_URL && env.STUDIO_BRIDGE_SECRET)
      });
      if(env.VERIFICATION_ENABLED!=='true') return reply({error:'disabled'},503);
      if(request.method==='GET' && mono) return reply({ok:true});
      requireThat(request.method==='POST','method_not_allowed',405);
      const raw=await readBody(request);
      // Corporate enrollment probes use an empty POST. Personal enrollment uses GET.
      if(mono && !raw.length) return reply({ok:true});
      const a=parse(raw);
      requireThat(a && typeof a==='object' && !Array.isArray(a));
      const studio=studioConnection(env);
      const ctx={env,http,map:{studio},...db(env,http)};
      async function loadAccount() {
        if(studio.selector) studio.account=await ctx.rpc('studio_account',{selector:studio.selector});
      }
      ctx.limit=(key,max,seconds)=>ctx.rpc('limit',{key:mac(env.MATCH_KEY,key),max,seconds});
      if(mono) {
        await loadAccount();
        return reply(await bankEvent(a,ctx));
      }
      if(a.op==='tick') {
        const time=request.headers.get('x-formis-time');
        requireThat(/^\d{10}$/.test(time) && Math.abs(Date.now()/1000-Number(time))<90 &&
           equal(request.headers.get('x-formis-signature'),mac(env.CRON_SECRET,time+'.tick')),'forbidden',403);
        requireThat(await ctx.limit('tick/'+time,1,180),'duplicate_tick',409);
        await loadAccount();
        return reply(await drain(ctx));
      }
      requireThat(request.headers.get('content-type')?.startsWith('application/json') &&
        request.headers.get('origin')===env.FORMIS_ORIGIN && !!env.FORMIS_ORIGIN,'forbidden',403);
      const ip=request.headers.get('x-vercel-forwarded-for') || request.headers.get('x-forwarded-for') || 'unknown';
      const poll=a.op==='status';
      requireThat(await ctx.limit((poll?'status/':'write/')+ip.split(',')[0],poll?80:32,60),'rate_limited',429);
      if (!poll && a.op!=='submit') await loadAccount();
      if(['dashboard','settings','probe','registerWebhook','review','dcard'].includes(a.op)) return reply(await admin(a,request,ctx));
      if(a.op==='prepare') return reply(await prepare(a,ctx));
      requireThat(['submit','status'].includes(a.op) && typeof a.id==='string' && typeof a.order==='string' &&
        uuid.test(a.id) && orderPattern.test(a.order));
      const payload={id:a.id,order:a.order};
      if(!poll && a.items!==undefined) {
        const redeem=redeemEnabled(env);
        requireThat(redeem ? a.consent==='redeem-v1' && a.previewConsent===undefined :
          a.previewConsent===true && a.consent===undefined,'dcard_unavailable',409);
        payload.certs=sealItems(a.items,a.id,env);
        requireThat(await dcardReady(ctx,payload.certs.length),'dcard_unavailable',409);
        if(redeem) {
          requireThat(Number.isSafeInteger(a.dcardDue) && payload.certs.reduce((sum,c)=>sum+c.amount,0)===a.dcardDue,
            'invalid_amount');
          payload.consent='redeem-v1';
          payload.dcardDue=a.dcardDue;
        }
      }
      const result=await ctx.rpc(a.op,payload);
      allow(result);
      return reply(result);
    } catch(e) {
      // Never serialize upstream responses, request bodies, exceptions or credentials.
      return e instanceof Problem ? reply({error:e.message},e.status) : reply({error:'verification_unavailable'},503);
    }
  };
}

export default { fetch:createApi(process.env) };
