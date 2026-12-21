import { bridge, mac, openPrivate, sealPrivate, requireThat, Problem } from './providers.mjs';
import { cloudBrowser } from './dcard-browser.mjs';

const retryableLogin=new Map([
  ['LAYOUT_CHANGED','dcard_layout'], ['FIELD_NOT_EMPTY','dcard_clear_field'],
  ['MULTIPLE_TABS','dcard_tabs'], ['SIGN_IN_REQUIRED','dcard_sign_in'],
  ['CHALLENGE','dcard_challenge']
]);
export const redeemEnabled=env=>env.CERTIFICATE_REVIEW?.trim()==='redeem';

// Only the authenticated studio dashboard receives these fixed messages.
// Never include environment values or provider responses.
function setupIssues(env) {
  const issues=[];
  if(!redeemEnabled(env) && env.CERTIFICATE_REVIEW?.trim()!=='true')
    issues.push('Set CERTIFICATE_REVIEW to true for previews or redeem for authorized activation.');
  if(!/^[0-9a-f]{32}$/i.test(env.CF_ACCOUNT_ID?.trim() || ''))
    issues.push('CF_ACCOUNT_ID needs the 32-character Cloudflare account ID.');
  if(!env.CF_BROWSER_TOKEN?.trim()) issues.push('Add CF_BROWSER_TOKEN.');
  if(!env.CERTIFICATE_KEY?.trim()) issues.push('Add CERTIFICATE_KEY.');
  else if(Buffer.from(env.CERTIFICATE_KEY,'base64').length!==32)
    issues.push('CERTIFICATE_KEY must decode to 32 bytes from Base64.');
  if((env.CRON_SECRET || '').length<32) issues.push('CRON_SECRET needs at least 32 characters and must match Vault.');
  return issues;
}
function rpc(ctx,op,fields={}) {
  return ctx.dcard(op,{...fields,url:ctx.env.FORMIS_ORIGIN+'/api/verify',
    proof:mac(ctx.env.CRON_SECRET,'dcard/ready')});
}

export async function dcardReady(ctx,count=1) {
  if(setupIssues(ctx.env).length) return false;
  try {
    return await rpc(ctx,'ready',{count,redeem:redeemEnabled(ctx.env)})===true;
  } catch { return false; }
}
export async function dcardPanel(ctx,actor) {
  const issues=setupIssues(ctx.env);
  if(issues.length) return {status:'Setup required',issues};
  try {
    const panel=await rpc(ctx,'panel',{actor});
    if (!panel) return {status:'Access denied'};
    const {seconds,login,linked,result,cards,scheduled,ready}=panel;
    const redeem=redeemEnabled(ctx.env);
    if(redeem && !panel.redemption) return {status:'Check DCard migration'};
    const status=!scheduled?'Scheduler paused':login?'Sign in pending':ready?(redeem?'Activation ready':'Preview ready'):
      seconds+50>550?'Daily limit':'Sign in required';
    return {status,seconds,login,linked,result,cards,ready,redeem,enabled:scheduled};
  } catch { return {status:'Check DCard migration'}; }
}

// Called only after the existing studio dashboard has authenticated the admin.
export async function manageDcard(ctx,actor,action) {
  const {env}=ctx;
  requireThat(!setupIssues(env).length,'dcard_unconfigured',409);
  const browser=ctx.browser || cloudBrowser(env,ctx.http);
  if(action==='forget') {
    const saved=await rpc(ctx,'forget',{actor});
    requireThat(saved!=='activating','dcard_activating',409);
    requireThat(saved,'forbidden',403);
    if(saved.login) await browser.close(openPrivate(saved.login,'dcard/login/'+actor,env));
    return;
  }
  if(action==='start') {
    const version=await rpc(ctx,'begin',{actor});
    requireThat(version && !['busy','quota','scheduler'].includes(version),'dcard_'+(version || 'unavailable'),409);
    let id;
    try {
      id=await browser.openLogin();
      const login=sealPrivate(id,'dcard/login/'+actor,env);
      requireThat(await rpc(ctx,'opened',{actor,version,login}),'dcard_expired');
    } catch(err) {
      if(id) await browser.close(id);
      await rpc(ctx,'cancel',{actor,version});
      throw new Problem(err.message==='quota'?'dcard_quota':'dcard_cloud',503);
    }
    return;
  }
  requireThat(action==='save');
  const pending=await rpc(ctx,'pending',{actor});
  requireThat(pending,'dcard_expired',409);
  const {version,login}=pending;
  let id, keepOpen=false;
  try {
    id=openPrivate(login,'dcard/login/'+actor,env);
    const result=await browser.finishLogin(id);
    const retry=retryableLogin.get(result.result);
    if(retry) {
      keepOpen=true;
      throw new Problem(retry,409);
    }
    requireThat(result.result==='CONNECTED' && result.state,'dcard_cloud',503);
    const state=sealPrivate(JSON.stringify(result.state),'dcard/state/'+version,env);
    requireThat(await rpc(ctx,'linked',{actor,version,state}),'dcard_expired',409);
  } catch(err) {
    if(!keepOpen) await rpc(ctx,'cancel',{actor,version});
    throw err instanceof Problem ? err : new Problem('dcard_cloud',503);
  } finally {
    if(id && !keepOpen) await browser.close(id);
  }
}

export async function checkNextDcard(ctx) {
  const {env}=ctx;
  if(setupIssues(env).length) return;
  const redeem=redeemEnabled(env);
  const item=await rpc(ctx,'claim',{enabled:true,redeem});
  if(!item) return;
  const {id,lease,version}=item;
  const scope='dcard/state/'+version;
  let answer;
  try {
    const session=JSON.parse(openPrivate(item.state,scope,env));
    const code=openPrivate(item.sealed,id+'/'+item.hash,env);
    const browser=ctx.browser || cloudBrowser(env,ctx.http);
    let activation;
    if(item.dcardDue!=null) {
      requireThat(redeem && Number.isSafeInteger(item.claimed) && item.claimed>0,'dcard_unavailable');
      activation={expected:item.claimed,authorize:async(face,before)=>{
        if(face!==item.claimed) return false;
        const {quote}=await bridge('quote',{order:item.order,country:item.country,method:'cert',slug:null},env,ctx.http);
        if(quote?.tenant!=='studio' || quote.kind!=='cert' || quote.key!==item.key ||
          quote.version!==item.orderVersion || quote.phase!==item.phase || quote.currency!==item.currency ||
          quote.due!==item.due || quote.dcardDue!==item.dcardDue) return false;
        return await rpc(ctx,'authorize',{id,lease,version,hash:item.hash,face,before,dcardDue:item.dcardDue})===true;
      }};
    }
    const check=await browser.check(session,code,activation);
    answer={result:check.result,face:check.face,after:check.after};
    if(check.state) answer.state=sealPrivate(JSON.stringify(check.state),scope,env);
  } catch(err) {
    answer={result:err.message==='quota'?'QUOTA':'UNKNOWN'};
  }
  await rpc(ctx,'finish',{id,lease,version,...answer});
}
