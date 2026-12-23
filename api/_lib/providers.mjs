import { createHmac, randomBytes, createCipheriv, createDecipheriv, createPublicKey, sign, verify, timingSafeEqual } from 'node:crypto';

const mono = 'https://api.monobank.ua';
const units = { UAH: 980, USD: 840, EUR: 978, GBP: 826, PLN: 985, CHF: 756 };
const personalCurrencies = new Set(['USD','UAH']);
export class Problem extends Error {
  constructor(code, status = 400) { super(code); this.status = status; }
}
export function requireThat(ok, code = 'invalid_request', status) {
  if (!ok) throw new Problem(code, status);
}
export function equal(a, b) {
  if (!a || !b) return false;
  const first = Buffer.from(a), second = Buffer.from(b);
  return first.length === second.length && timingSafeEqual(first, second);
}
export function mac(secret, value) {
  requireThat(secret?.length >= 32, 'missing_key', 503);
  return createHmac('sha256', secret).update(value).digest('hex');
}
export function cents(value) {
  requireThat(/^\d{1,10}(?:[.]\d{1,2})?$/.test(String(value)) && Number(value)>0, 'invalid_amount');
  return Math.round(Number(value) * 100);
}
function certificateKey(env) {
  const key = Buffer.from(env.CERTIFICATE_KEY || '', 'base64');
  requireThat(key.length === 32, 'missing_key', 503);
  return key;
}
export function sealPrivate(value,purpose,env) {
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',certificateKey(env),iv);
  cipher.setAAD(Buffer.from(purpose));
  const body=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
  return [iv,body,cipher.getAuthTag()].map(part=>part.toString('base64url')).join('.');
}
export function openPrivate(sealed,purpose,env) {
  const [iv,body,tag]=sealed.split('.').map(part=>Buffer.from(part,'base64url'));
  requireThat(iv.length===12 && tag.length===16,'invalid_record');
  const decipher=createDecipheriv('aes-256-gcm',certificateKey(env),iv);
  decipher.setAAD(Buffer.from(purpose));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body),decipher.final()]).toString('utf8');
}
export function sealItems(items, job, env) {
  requireThat(Array.isArray(items) && items.length >= 1 && items.length <= 10, 'invalid_items');
  const seen = new Set();
  return items.map(item => {
    const code = typeof item?.code === 'string' ? item.code.trim() : '';
    requireThat(/^[\x21-\x7e]{4,200}$/.test(code) && !code.includes('://'), 'invalid_certificate');
    const hash = mac(env.MATCH_KEY, 'certificate/' + code.toUpperCase());
    requireThat(!seen.has(hash), 'duplicate_certificate');
    seen.add(hash);
    const sealed=sealPrivate(code,job+'/'+hash,env);
    return { hash, sealed, amount: cents(item.amount) };
  });
}

export function connectionMap(env) {
  const map = JSON.parse(env.FORMIS_CONNECTIONS || '{}');
  const accounts = new Set();
  for (const [tenant, cfg] of Object.entries(map)) {
    requireThat(tenant === 'studio' || /^[a-f0-9-]{36}$/.test(tenant), 'bad_config', 503);
    if (cfg.grant) {
      const [iv, data, tag]=cfg.grant.split('.').map(part=>Buffer.from(part,'base64url'));
      const decrypt=createDecipheriv('aes-256-gcm',Buffer.from(env.GRANT_KEY,'base64'),iv);
      decrypt.setAAD(Buffer.from('mono/'+tenant));
      decrypt.setAuthTag(tag);
      cfg.requestId=Buffer.concat([decrypt.update(data),decrypt.final()]).toString('utf8');
    }
    if (!cfg.account) continue;
    requireThat(/^[a-zA-Z0-9_-]{4,120}$/.test(cfg.account) && !accounts.has(cfg.account), 'duplicate_or_invalid_account', 503);
    accounts.add(cfg.account);
    requireThat((tenant === 'studio' && cfg.token && !cfg.requestId) || (cfg.requestId && !cfg.token), 'provider_access_required', 503);
  }
  return map;
}

// Match the checkout's supported regions. The verification tests check both lists together.
const studioRegions = new Set(`
AD AE AF AG AI AL AM AO AR AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BR BS BT BW BY
BZ CA CD CF CG CH CI CK CL CM CN CO CR CU CV CW CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ
FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN
IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC
MD ME MF MG MH MK ML MM MN MO MQ MR MS MT MU MV MW MX MY MZ NA NC NE NG NI NL NO NP NR NZ OM PA
PE PF PG PH PK PL PM PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS
ST SV SX SY SZ TC TD TG TH TJ TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VG VI VN VU WS
XK YE YT ZA ZM ZW
`.trim().split(/\s+/));
const eligibleRegion = country => country !== 'RU' && studioRegions.has(country);

export function allowsCountry(cfg, country) {
  return eligibleRegion(country) && Array.isArray(cfg?.countries) && cfg.countries.includes(country);
}

// A personal token belongs to the studio alone. No Int connection is loaded in this release.
export function studioConnection(env) {
  if (env.MONO_PERSONAL_TOKEN === undefined) {
    if (env.MONO_ACCOUNT_TYPE !== undefined) return {};
    const {studio} = JSON.parse(env.FORMIS_CONNECTIONS || '{}');
    if (!studio?.token || studio.requestId || studio.grant) return {};
    return {...connectionMap({FORMIS_CONNECTIONS:JSON.stringify({studio})}).studio,accountType:'fop'};
  }
  const token=env.MONO_PERSONAL_TOKEN.trim();
  const accountType=(env.MONO_ACCOUNT_TYPE ?? 'fop').trim().toLowerCase();
  const currency=env.MONO_CURRENCY?.trim().toUpperCase();
  const suffix=env.MONO_IBAN_LAST4?.trim();
  const scope=(env.MONO_COUNTRIES || '').trim().toUpperCase();
  const countries=scope==='ALL_EXCEPT_RU'
    ? [...studioRegions].filter(eligibleRegion).sort()
    : [...new Set(scope.split(',').map(c=>c.trim()).filter(Boolean))].sort();
  const valid=token && !/\s/.test(token) && units[currency] && /^\d{4}$/.test(suffix) &&
    (accountType==='fop' || (accountType==='personal' && personalCurrencies.has(currency))) &&
    countries.length>0 && countries.every(eligibleRegion);
  const cfg={token,accountType,currency,suffix,method:'card',countries,approved:!!valid,
    telegramChatId:env.TELEGRAM_CHAT_ID,webhook:env.FORMIS_WEBHOOK_URL,webhookSecret:env.FORMIS_WEBHOOK_SECRET};
  if(env.MONO_DAILY_LIMIT?.trim()) {
    cfg.dailyLimit=Number(env.MONO_DAILY_LIMIT);
    if (!Number.isInteger(cfg.dailyLimit)) cfg.approved=false;
  }
  // Preserve existing FOP connections, but never reuse one in personal mode.
  const scopeKey=accountType==='personal' ? 'studio/personal' : 'studio';
  if(cfg.approved) cfg.selector=mac(env.MATCH_KEY,JSON.stringify([scopeKey,token,currency,suffix,countries]));
  return cfg;
}
export function binding(cfg, env) {
  const prefix=cfg?.accountType==='personal' ? 'personal/' : '';
  return cfg?.account && cfg.approved === true && cfg.method && units[cfg.currency] &&
      Array.isArray(cfg.countries) && cfg.countries.length && cfg.countries.every(c=>/^[A-Z]{2}$/.test(c))
    ? mac(env.MATCH_KEY, prefix+JSON.stringify([cfg.account, cfg.currency, cfg.method, cfg.countries])) : null;
}
export function txHash(id, env) {
  return mac(env.MATCH_KEY, 'monobank/' + id);
}
// A statement ID is opaque. Preserve trailing padding exactly as returned by mono.
export function validTransactionId(id) {
  return typeof id==='string' && id.length<=160 && /^[\w+/-]+={0,2}$/.test(id);
}
export function bankHeaders(path, cfg, env) {
  if (cfg.token) return { 'X-Token': cfg.token };
  requireThat(cfg.requestId,'provider_access_required',503);
  return { ...providerHeaders(path, cfg.requestId, env), 'X-Request-Id':cfg.requestId };
}
export function providerHeaders(path, parameter, env) {
  const time = String(Math.floor(Date.now()/1000));
  const key = env.MONO_PRIVATE_KEY?.replaceAll('\\n', '\n');
  requireThat(key && env.MONO_KEY_ID, 'provider_access_required', 503);
  const signature = sign('sha256', Buffer.from(time + parameter + path), {
    key, dsaEncoding: 'ieee-p1363'
  }).toString('base64');
  return { 'X-Key-Id': env.MONO_KEY_ID, 'X-Time': time, 'X-Sign': signature };
}
export async function monoGet(path, cfg, env, http) {
  const response = await http(mono + path, {
    headers: bankHeaders(path, cfg, env), redirect: 'error', signal: AbortSignal.timeout(7000)
  });
  if ([401,403].includes(response.status)) throw new Problem('bank_access_revoked', 503);
  if (response.status===429) throw new Problem('bank_limit', 429);
  requireThat(response.ok, 'bank_unavailable', 503);
  return response.json();
}

// Use the NBU rate effective on the Kyiv calendar date requested by the database.
// The public lookup receives no customer, order or bank details.
export async function nbuUsdRate(day, http) {
  requireThat(/^\d{4}-\d{2}-\d{2}$/.test(day),'rate_unavailable',503);
  const date=day.replaceAll('-','');
  const url='https://bank.gov.ua/NBU_Exchange/exchange_site?start='+date+'&end='+date+
    '&valcode=usd&sort=exchangedate&order=desc&json';
  try {
    const response=await http(url,{redirect:'error',signal:AbortSignal.timeout(5000)});
    if(response.ok) {
      const rows=await response.json();
      const row=Array.isArray(rows) && rows.length===1 && rows[0];
      if(row?.cc==='USD' && row.r030===840 && row.units===1 && row.exchangedate===day.split('-').reverse().join('.') &&
          Number.isFinite(row.rate) && row.rate>0 && row.rate===row.rate_per_unit &&
          /^\d{1,4}(?:\.\d{1,4})?$/.test(String(row.rate))) return row.rate;
    }
  } catch { /* Never substitute a cached or estimated rate for a new payment. */ }
  throw new Problem('rate_unavailable',503);
}
const personalCardTypes = new Set(['black','white','platinum','iron']);

export async function checkAccount(cfg, env, http) {
  const personal=cfg.accountType==='personal';
  if (personal) requireThat(cfg.selector && cfg.token && personalCurrencies.has(cfg.currency),'unconfigured',409);
  const info = await monoGet('/personal/client-info', cfg, env, http);
  // Only the token owner's own cards qualify. Managed clients and savings jars are separate.
  const owned=info.accounts || [];
  const accounts=personal ? owned : [...owned, ...(info.managedClients || []).flatMap(c => c.accounts || [])];
  const candidates = accounts.filter(a=>a?.currencyCode===units[cfg.currency] &&
    (cfg.selector ? typeof a.iban==='string' && a.iban.endsWith(cfg.suffix) : a.id===cfg.account));
  const matching = candidates.filter(a=>personal ? personalCardTypes.has(a.type) : a.type==='fop');
  if (!matching.length && candidates.length)
    throw new Problem(personal ? 'personal_card_required' : 'business_account_required',409);
  requireThat(matching.length===1 && /^[a-zA-Z0-9_-]{4,120}$/.test(matching[0]?.id || ''),
    matching.length>1?'ambiguous_account':'account_or_currency_mismatch',409);
  return {id:matching[0].id,webhook:info.webHookUrl};
}
export function verifyBankSignature(raw, headers, sync) {
  const point = Buffer.from(sync.serverPubKey,'base64');
  requireThat(headers.get('x-key-id') === sync.serverKeyId && point.length===65 && point[0]===4, 'invalid_signature', 403);
  const key = createPublicKey({ format:'jwk', key:{
    kty:'EC', crv:'secp256k1', x:point.subarray(1,33).toString('base64url'), y:point.subarray(33).toString('base64url')
  }});
  requireThat(verify('sha256',raw,{ key, dsaEncoding:'ieee-p1363' },Buffer.from(headers.get('x-sign')||'','base64')), 'invalid_signature',403);
}

// Webhooks are wake-up hints. Only a statement obtained with the bound credentials is evidence.
export function reconcile(rows, job, env, now = Date.now(), {inspect=false,allowHold=false}={}) {
  requireThat(Array.isArray(rows), 'bank_unavailable', 503);
  if (rows.length >= 500) return { credits:[], reason:'statement_truncated' };
  const credits = new Map();
  const unlabelled = new Set();
  const start = Math.floor(Date.parse(job.created_at)/1000);
  const end = Math.floor(Math.min(now,Date.parse(job.expires_at))/1000);
  let reason;
  const held = new Set();
  let referencedHold;
  for (const tx of rows) {
    const comment = typeof tx?.comment === 'string' ? tx.comment.trim().toUpperCase() : '';
    const valid=validTransactionId(tx?.id) && Number.isSafeInteger(tx.amount) && tx.amount>0 &&
      tx.operationAmount===tx.amount && Number.isSafeInteger(tx.time) && tx.time>=start && tx.time<=end &&
      units[job.currency] && tx.currencyCode===units[job.currency];
    // Keep unlabelled transfers separate. Only the DB can check other orders
    // and apply the studio's opt-in policy while reserving a transaction.
    if (!comment && (tx?.comment==null || typeof tx.comment==='string') &&
        valid && !/FP-/i.test(tx.description || '') && !Number(job.received) && tx.amount===Number(job.due)) {
      if (tx.hold===true) held.add(tx);
      else if (tx.hold===false) unlabelled.add(tx);
    }
    if (!comment.includes(job.reference)) continue;
    if (comment !== job.reference) { reason='ambiguous_reference'; continue; }
    if (tx.hold === true) {
      if (valid && tx.amount===Number(job.due)) referencedHold=tx;
      reason='unsettled_transfer';
      continue;
    }
    if (tx.hold !== false || !valid) {
      reason='transaction_mismatch'; continue;
    }
    const hash=txHash(tx.id,env);
    const previous=credits.get(hash);
    if(previous && (previous.amount!==tx.amount || previous.time!==tx.time)) reason='transaction_conflict';
    credits.set(hash,{hash,amount:tx.amount,time:tx.time});
  }
  const list=[...credits.values()];
  // A single held credit may be proposed only by the scheduled studio worker.
  // It is never a direct credit or a manual selection. SQL rechecks the policy,
  // the time, competing orders and the global transaction reservation.
  if (allowHold && !inspect && job.tenant==='studio' && job.currency==='UAH' &&
      job.kind==='card' && job.method==='card' && job.status==='VERIFYING' &&
      job.started_at && !job.decision && !Number(job.received) && !list.length &&
      (!reason || reason==='unsettled_transfer')) {
    const tx=referencedHold || held.values().next().value;
    if (tx && !rows.some(other=>other!==tx && (
      other?.id===tx.id ||
      (other?.currencyCode===tx.currencyCode && other.amount===tx.amount &&
        other.time>=start && other.time<=end) ||
      (typeof other?.comment==='string' && other.comment.toUpperCase().includes(job.reference))
    ))) {
      return {credits:[],hint:referencedHold?'bank_hold':'possible_hold',
        holdCandidate:{hash:txHash(tx.id,env),amount:tx.amount,time:tx.time}};
    }
  }
  if (reason==='unsettled_transfer' && !list.length) return {credits:[], pending:true};
  if (list.reduce((sum,t)=>sum+t.amount,0)<Number(job.received)) reason='statement_changed';
  if (!reason && !list.length) {
    // A pending row can coexist with a settled row. Keep both visible to the
    // operator, but never offer a candidate while a matching hold is present.
    if (held.size) {
      const hint=unlabelled.size ? 'mixed_hold'
        : new Set([...held].map(tx=>tx.id)).size>1 ? 'multiple_holds' : 'possible_hold';
      return unmatched(hint);
    }
    const first=unlabelled.values().next().value;
    if (first) {
      const conflict=rows.some(tx=>unlabelled.has(tx)
        ? tx.id!==first.id || tx.time!==first.time : tx?.id===first.id);
      if (conflict) return unmatched('multiple_transfers');
      return {credits:[],hint:'missing_reference',candidate:{hash:txHash(first.id,env),amount:first.amount,time:first.time}};
    }
    return {credits:[],hint:'no_matching_transfer'};
  }
  return {credits:list, reason};

  function unmatched(hint) {
    const result={credits:[],hint};
    if (!inspect) return result;
    // Only the authenticated admin search needs this snapshot. Never send
    // identifiers, account details, comments or the rest of the statement.
    const unique=new Map();
    for (const {id,time,hold} of [...held,...unlabelled]) {
      unique.set(JSON.stringify([id,time,hold]),{time,hold});
    }
    result.inspection={from:start,to:end,entries:[...unique.values()].sort((a,b)=>a.time-b.time)};
    return result;
  }
}

// Signed requests to a separate, owner-controlled Apps Script deployment.
export async function bridge(command, input, env, http) {
  const url=env.STUDIO_BRIDGE_URL;
  requireThat(/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url), 'studio_unconfigured',503);
  const payload=JSON.stringify({command,...input,issued:Date.now(),nonce:randomBytes(16).toString('hex')});
  const response=await http(url,{
    method:'POST',body:JSON.stringify({payload,signature:mac(env.STUDIO_BRIDGE_SECRET,payload)}),
    headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(12000)
  });
  requireThat(response.ok,'studio_unavailable',503);
  const result=await response.json();
  requireThat(result.ok, result.error==='order_changed'?'order_changed':'studio_unavailable',409);
  return result;
}

export async function notify(event,cfg,env,http) {
  const r=event.receipt;
  const data={id:event.id,type:'payment.'+event.event.toLowerCase(),tenant:event.tenant,order:r.order,
    phase:r.phase,amountMinor:r.received,currency:r.currency,source:r.source,confirmedAt:r.confirmedAt};
  if(r.dcardDue) data.dcardReceivedMinor=r.dcardReceived;
  let url, body, headers={'Content-Type':'application/json'};
  if(event.channel==='telegram') {
    requireThat(/^-?\d+$/.test(String(cfg?.telegramChatId)) && env.TELEGRAM_BOT_TOKEN,'telegram_unconfigured');
    url='https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/sendMessage';
    body=JSON.stringify({chat_id:cfg.telegramChatId,text:['FORMIS Pay',event.event,r.order,r.phase,
      r.dcardDue ? (r.dcardReceived/100)+' DCoin' : (r.received/100).toFixed(2)+' '+r.currency,'Account '+event.tenant].join(' · ')});
  } else {
    // URLs come exclusively from the operator's encrypted deployment settings.
    url=new URL(cfg.webhook);
    requireThat(url.protocol==='https:' && !url.username && !url.password && !url.port,'invalid_endpoint');
    const timestamp=String(Math.floor(Date.now()/1000));
    body=JSON.stringify(data);
    headers['X-Formis-Time']=timestamp;
    headers['X-Formis-Signature']=mac(cfg.webhookSecret,timestamp+'.'+body);
    headers['Idempotency-Key']=event.id;
  }
  const response=await http(url,{method:'POST',headers,body,redirect:'error',signal:AbortSignal.timeout(5000)});
  requireThat(response.ok,'delivery_failed');
  if(event.channel==='telegram') requireThat((await response.json()).ok===true,'delivery_failed');
}
