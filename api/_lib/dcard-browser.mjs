// The only permitted interaction with a code is the first, non-redeeming preview.
// Do not change Continue into a submit-by-Enter or a general "next button" selector.
const origin='https://donatov.net';
const formUrl=origin+'/profile/dcard/activate';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const choice=/выбер(?:ите|и)\s+(?:способ|вариант)\s+активации|способ\s+активации|choose (?:an? |your )?activation (?:method|option)/i;
const previewPage=url=>url===formUrl || url===formUrl+'/';

function loginOrChallenge(text) {
  if (/captcha|проверка безопасности|подтвердите,? что вы|подтверждение входа|двухфакторн|код из (?:смс|письма)|verify you are human|two.factor authentication/i.test(text))
    return 'CHALLENGE';
  if (/войдите в аккаунт|войти в аккаунт|требуется авторизация|войдите в профиль|sign in to continue|log in to continue/i.test(text))
    return 'SIGN_IN_REQUIRED';
}

// Only a labelled nominal or a stand-alone DCoin amount next to the activation
// choices counts. A wallet balance, an order price or an unrelated number never does.
export function readPreview(text) {
  const clean=text.replace(/[\u00a0\u202f]/g,' ').replace(/[ \t]+/g,' ');
  const blocked=loginOrChallenge(clean);
  if(blocked) return {result:blocked};
  const errors=[
    ['USED',/(?:карта|код|dcard|сертификат)\s+(?:был[аи]? )?уже (?:активирован|использован)|already (?:redeemed|used|activated)/i],
    ['EXPIRED',/срок действия (?:карты|кода|сертификата) (?:ист[её]к|закончился)|(?:card|code) (?:has )?expired/i],
    ['INVALID',/неверный код|(?:код|карта|dcard) (?:не найден|недействител|некоррект|неверен)|invalid (?:gift card|code)|code not found/i]
  ].filter(([,pat])=>pat.test(clean));
  if(errors.length) return {result:errors.length===1 && !choice.test(clean)?errors[0][0]:'UNKNOWN'};
  if(!choice.test(clean)) return null;
  const lines=clean.split('\n').map(s=>s.trim()).filter(Boolean);
  const idx=lines.findIndex(l=>choice.test(l));
  const nearby=lines.slice(Math.max(0,idx-6),idx+7);
  const amounts=[];
  for (const [i,line] of nearby.entries()) {
    const match=line.match(/^(?:(номинал(?: карты| dcard)?|face value|card value)\s*[:\-]?\s*)?(\d{1,3}(?: \d{3})+|\d{1,10})(?:[.,](\d{1,2}))?\s*(dcoins?|дкоин(?:ов|а)?)?$/i);
    if(!match) continue;
    const before=nearby[i-1] || '';
    if(!match[1] && /баланс|кошел[её]к|balance|wallet/i.test(before)) continue;
    if(!match[1] && !/^(?:номинал(?: карты)?|face value|card value)\s*:?$/i.test(before) &&
       !(match[4] && (choice.test(before) || choice.test(nearby[i+1] || '')))) continue;
    const minor=Number(match[2].replaceAll(' ',''))*100 + Number((match[3]||'').padEnd(2,'0'));
    if(minor>0 && minor<=999999999999) amounts.push(minor);
  }
  return amounts.length===1 ? {result:'PREVIEW',face:amounts[0]} : null;
}

async function inspect(page) {
  if(!previewPage(page.url())) return {result:'SIGN_IN_REQUIRED'};
  if(await page.locator('iframe[src*="captcha" i]:visible,iframe[src*="challenges.cloudflare.com"]:visible').count())
    return {result:'CHALLENGE'};
  const dialog=page.locator('[role="dialog"]:visible,dialog[open]:visible');
  const root=await dialog.count()===1 ? dialog : page.locator('body');
  const text=await root.innerText({timeout:1200});
  const blocked=loginOrChallenge(text);
  return blocked ? {result:blocked} : {text};
}

async function entry(page) {
  const box=page.getByRole('textbox',{name:/код|code/i}).or(page.getByPlaceholder(/код|code/i))
    .filter({visible:true});
  const next=page.getByRole('button',{name:/^(продолжить|continue)$/i}).filter({visible:true});
  const until=Date.now()+5500;
  do {
    const view=await inspect(page);
    if(view.result) return view;
    if(choice.test(view.text) || readPreview(view.text)) return {result:'LAYOUT_CHANGED'};
    if(/d[сc]ard|подарочн[а-яё]* карт|gift card/i.test(view.text) && await box.count()===1 && await next.count()===1) {
      const type=await box.getAttribute('type',{timeout:1000});
      if(![null,'text','search','tel'].includes(type) || await box.inputValue({timeout:1000})) return {result:'LAYOUT_CHANGED'};
      return {box,next};
    }
    await pause(250);
  } while(Date.now()<until);
  return {result:'LAYOUT_CHANGED'};
}

export async function previewOnPage(page,code) {
  const form=await entry(page);
  if(form.result) return form;
  if(!previewPage(page.url())) return {result:'UNKNOWN'};
  await form.box.fill(code,{timeout:1800});
  const before=await inspect(page);
  if(before.result) return before;
  if(choice.test(before.text) || readPreview(before.text) || !previewPage(page.url()) ||
    await form.box.inputValue({timeout:1000})!==code) return {result:'UNKNOWN'};
  // Never select an activation method, click Activate, follow a gift link or handle a challenge.
  await form.next.click({timeout:2000});
  const until=Date.now()+6500;
  let last;
  do {
    await pause(300);
    const view=await inspect(page);
    if(view.result) return view;
    const result=readPreview(view.text);
    if(result && last?.result===result.result && last?.face===result.face) return result;
    last=result;
  } while(Date.now()<until);
  return {result:'UNKNOWN'};
}

// Capture only the authorised, short-lived cloud login, never a local browser
// profile or any other origin (including the user's identity provider).
async function ownState(context) {
  const state=await context.storageState();
  const cookies=state.cookies.filter(c=>c.domain==='donatov.net'||c.domain==='.donatov.net');
  const origins=state.origins.filter(o=>o.origin===origin);
  if(!cookies.length && !origins.some(o=>o.localStorage.length)) return null;
  return {cookies,origins};
}

export function cloudBrowser(env,http) {
  const base='https://api.cloudflare.com/client/v4/accounts/'+env.CF_ACCOUNT_ID.trim()+'/browser-run/devtools/browser';
  const headers={Authorization:'Bearer '+env.CF_BROWSER_TOKEN.trim()};
  const path=id=>{
    if(!/^[a-zA-Z0-9_-]{8,100}$/.test(id)) throw new Error('session');
    return '/'+id;
  };
  async function request(method,url) {
    const response=await http(base+url,{method,headers,redirect:'error',signal:AbortSignal.timeout(4500)});
    if(!response.ok) throw new Error(response.status===429?'quota':'cloud');
    if(method==='DELETE') return;
    const data=await response.json();
    return data.result ?? data;
  }
  async function launch(ms) {
    const {sessionId}=await request('POST','?recording=false&keep_alive='+ms);
    path(sessionId);
    return sessionId;
  }
  async function close(id) {
    try { await request('DELETE',path(id)); } catch { /* Cloudflare idle expiry is the fallback. */ }
  }
  async function attach(id) {
    const {chromium}=await import('playwright-core');
    return chromium.connectOverCDP(base.replace('https:','wss:')+path(id),{headers,timeout:5000});
  }
  return {
    close,
    async openLogin() {
      const id=await launch(150000);
      try {
        await request('PUT',path(id)+'/json/new?url='+encodeURIComponent(formUrl));
        return id;
      } catch(error) { await close(id); throw error; }
    },
    async finishLogin(id) {
      let browser;
      try {
        browser=await attach(id);
        const pages=browser.contexts().flatMap(c=>c.pages()).filter(p=>previewPage(p.url()));
        if(pages.length!==1) return {result:'SIGN_IN_REQUIRED'};
        const page=pages[0];
        const check=await entry(page);
        if(check.result) return check;
        const state=await ownState(page.context());
        return state?{result:'CONNECTED',state}:{result:'SIGN_IN_REQUIRED'};
      } finally {
        await close(id);
        await browser?.close().catch(()=>{});
      }
    },
    async check(state,code) {
      const id=await launch(12000);
      let browser;
      try {
        browser=await attach(id);
        const context=await browser.newContext({storageState:state,acceptDownloads:false,serviceWorkers:'block'});
        await context.route('**/*',route=>{
          const req=route.request();
          const url=new URL(req.url());
          if(url.protocol!=='https:' || !(url.origin===origin || url.hostname.endsWith('.donatov.net'))) return route.abort();
          if(req.isNavigationRequest() && url.origin!==origin) return route.abort();
          return route.continue();
        });
        const page=await context.newPage();
        page.setDefaultTimeout(2000);
        await page.goto(formUrl,{waitUntil:'domcontentloaded',timeout:8500});
        const answer=await previewOnPage(page,code);
        if(answer.result==='PREVIEW') answer.state=await ownState(context);
        return answer;
      } finally {
        await close(id);
        await browser?.close().catch(()=>{});
      }
    }
  };
}
