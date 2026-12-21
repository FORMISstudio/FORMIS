import { mac, openPrivate, sealPrivate, requireThat, Problem } from './providers.mjs';
import { cloudBrowser } from './dcard-browser.mjs';

// Only the authenticated studio dashboard receives these fixed messages.
// Never include environment values or provider responses.
function setupIssues(env) {
  const issues=[];
  if(env.CERTIFICATE_REVIEW?.trim()!=='true') issues.push('Set CERTIFICATE_REVIEW to true.');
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

export async function dcardReady(ctx) {
  if(setupIssues(ctx.env).length) return false;
  try { return await rpc(ctx,'ready')===true; } catch { return false; }
}
export async function dcardPanel(ctx,actor) {
  const issues=setupIssues(ctx.env);
  if(issues.length) return {status:'Setup required',issues};
  try {
    const panel=await rpc(ctx,'panel',{actor});
    if (!panel) return {status:'Access denied'};
    const {seconds,login,linked,result,cards,scheduled,ready}=panel;
    const status=!scheduled?'Scheduler paused':login?'Sign in pending':ready?'Preview ready':
      seconds+50>550?'Daily limit':'Sign in required';
    return {status,seconds,login,linked,result,cards,ready,enabled:scheduled};
  } catch { return {status:'Check DCard migration'}; }
}

// Called only after the existing studio dashboard has authenticated the admin.
export async function manageDcard(ctx,actor,action) {
  const {env}=ctx;
  requireThat(!setupIssues(env).length,'dcard_unconfigured',409);
  const browser=ctx.browser || cloudBrowser(env,ctx.http);
  if(action==='forget') {
    const saved=await rpc(ctx,'forget',{actor});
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
  try {
    const id=openPrivate(login,'dcard/login/'+actor,env);
    const result=await browser.finishLogin(id);
    requireThat(result.result==='CONNECTED' && result.state,
      result.result==='LAYOUT_CHANGED'?'dcard_layout':'dcard_sign_in',409);
    const state=sealPrivate(JSON.stringify(result.state),'dcard/state/'+version,env);
    requireThat(await rpc(ctx,'linked',{actor,version,state}),'dcard_expired',409);
  } catch(err) {
    await rpc(ctx,'cancel',{actor,version});
    throw err instanceof Problem ? err : new Problem('dcard_cloud',503);
  }
}

export async function checkNextDcard(ctx) {
  const {env}=ctx;
  if(setupIssues(env).length) return;
  const item=await rpc(ctx,'claim',{enabled:true});
  if(!item) return;
  const {id,lease,version}=item;
  const scope='dcard/state/'+version;
  let answer;
  try {
    const session=JSON.parse(openPrivate(item.state,scope,env));
    const code=openPrivate(item.sealed,id+'/'+item.hash,env);
    const browser=ctx.browser || cloudBrowser(env,ctx.http);
    const check=await browser.check(session,code);
    answer={result:check.result,face:check.face};
    if(check.state) answer.state=sealPrivate(JSON.stringify(check.state),scope,env);
  } catch(err) {
    answer={result:err.message==='quota'?'QUOTA':'UNKNOWN'};
  }
  await rpc(ctx,'finish',{id,lease,version,...answer});
}
