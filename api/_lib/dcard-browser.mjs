// All requests start with a non-redeeming preview. Only a separate, single-use
// authorization for a consenting order can advance past the preview.
const origin='https://donatov.net';
const formUrl=origin+'/profile/dcard/activate';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const choice=/выбер(?:ите|и)\s+(?:способ|вариант)\s+активации|способ\s+активации|choose (?:an? |your )?activation (?:method|option)/i;
const prompt=/^(?:введите код (?:подарочной )?карты|enter (?:the |your )?(?:gift )?card code)\s*[:.]?$/i;
const instructions=/введите\s+код\s+подарочной\s+карты\s*,?\s*чтобы\s+е[её]\s+активировать/i;
const cardText=/d[сc]ard|подарочн[а-яё]* карт|введите код карты|gift card|enter (?:the |your )?card code/i;
const proceed=/^(продолжить|continue)$/i;
const activate=/^(?:активировать(?: себе| на свой аккаунт)?|activate(?: for myself)?)$/i;
const give=/^(?:подарить(?: другу)?|gift(?: to a friend)?)$/i;
const success=/(?:карта|dcard|сертификат)\s+(?:была\s+)?(?:успешно\s+)?активирован[а]?|вы успешно активировали (?:карту|dcard)|(?:card|dcard) (?:was |has been )?(?:successfully )?activated|успешная активация|активация прошла успешно/i;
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
  // A cookie notice can be the only "dialog" on a page with an inline DCard form.
  const modal=await dialog.count()===1 ? await dialog.innerText({timeout:1200}) : '';
  const text=modal && (loginOrChallenge(modal) || cardText.test(modal) || choice.test(modal) || readPreview(modal))
    ? modal : await page.locator('body').innerText({timeout:1200});
  const blocked=loginOrChallenge(text);
  return blocked ? {result:blocked} : {text};
}

async function cardField(page) {
  // The compact layout can put the prompt, description and field in one node.
  // Resolve the nearest panel with an input, never the first input on the page.
  let anchor=page.getByText(prompt).filter({visible:true});
  if(!await anchor.count()) anchor=page.getByText(instructions).filter({visible:true});
  const count=await anchor.count();
  if(count>1) return null;
  const fields='input:not([type]),input[type="text"],input[type="tel"],textarea';
  if(count===1) {
    const region=anchor.locator('xpath=ancestor-or-self::*[not(self::body or self::html) and (.//input[not(@type) or @type="text" or @type="tel"] or .//textarea)][1]');
    const inside=region.locator(fields).filter({visible:true});
    if(await inside.count()) {
      if(await inside.count()!==1 || await inside.getAttribute('role')==='searchbox') return null;
      const hint=await inside.getAttribute('placeholder') || '';
      if(/search|найти|поиск|email|пароль|password/i.test(hint)) return null;
      return inside;
    }
  }
  const explicit=page.getByRole('textbox',{name:/код|code/i}).or(page.getByPlaceholder(/код|code/i));
  const named=page.locator(fields).and(explicit).filter({visible:true});
  return await named.count()===1 ? named : null;
}

async function entry(page,forLogin=false) {
  const next=page.getByRole('button',{name:proceed}).filter({visible:true});
  const until=Date.now()+5500;
  do {
    const view=await inspect(page);
    if(view.result) return view;
    if(choice.test(view.text) || readPreview(view.text)) return {result:'LAYOUT_CHANGED'};
    const box=cardText.test(view.text) ? await cardField(page) : null;
    if(box && await box.isEditable({timeout:1000})) {
      if(await box.evaluate(node=>node.value.length>0,null,{timeout:1000}))
        return {result:forLogin?'FIELD_NOT_EMPTY':'LAYOUT_CHANGED'};
      // Saving a session is read-only. A Continue button is only needed for a preview.
      if(forLogin) return {box};
      if(await next.count()!==1) return {result:'LAYOUT_CHANGED'};
      return {box,next};
    }
    await pause(250);
  } while(Date.now()<until);
  return {result:'LAYOUT_CHANGED'};
}

export async function checkLoginPage(page) {
  const form=await entry(page,true);
  return form.result || 'FORM_READY';
}

// Some versions show only the card artwork, its value and the two actions.
// Inspect their shared panel, never an unrelated number from the page header.
async function cardActions(page) {
  const action=page.getByRole('button',{name:activate}).filter({visible:true});
  if(await action.count()!==1 || !await action.isEnabled({timeout:800})) return null;
  const panel=await action.evaluate((button,{gift,method})=>{
    if(button.closest('a[href]') || button.hasAttribute('formaction')) return null;
    const giftLabel=new RegExp(gift,'i'), promptLabel=new RegExp(method,'i');
    for(let node=button.parentElement;node && node!==document.body;node=node.parentElement) {
      if(node.querySelector('nav,header,[role="banner"]')) break;
      const text=node.innerText;
      const hasGift=[...node.querySelectorAll('button,a,[role=button]')].some(other=>
        other!==button && other.getClientRects().length && giftLabel.test(other.innerText.trim()));
      if(!hasGift && !promptLabel.test(text)) continue;
      if(node.querySelector('input:not([type=hidden]),textarea')) return null;
      const values=text.replace(/[\u00a0\u202f]/g,' ').split('\n')
        .map(line=>line.trim()).filter(line=>/^(?:(?:номинал(?: карты| dcard)?|face value|card value)\s*[:\-]?\s*)?(?:\d{1,3}(?: \d{3})+|\d{1,10})(?:[.,]\d{1,2})?\s*(?:dcoins?|дкоин(?:ов|а)?)?$/i.test(line));
      if(values.length>1 || /баланс|кошел[её]к|wallet|balance|цена|price/i.test(text)) return null;
      if(values.length===1) return values[0];
    }
    return null;
  },{gift:give.source,method:choice.source},{timeout:1000});
  if(!panel) return null;
  const amount=panel.match(/(\d[\d ]*(?:[.,]\d{1,2})?)/)?.[1];
  const face=Math.round(Number(amount?.replaceAll(' ','').replace(',','.'))*100);
  return Number.isSafeInteger(face) && face>0 && face<=999999999999 ? {action,face} : null;
}

async function wallet(page) {
  // Accept a uniquely identifiable balance or the wallet chip in the site header.
  const amounts=await page.evaluate(()=>{
    const candidates=document.querySelectorAll('a[href*="/balance"],a[href*="/wallet"],[data-testid*="balance" i],header [class*="balance" i],header [class*="wallet" i],header a,header button,[role="banner"] a,[role="banner"] button');
    const found=[];
    for(const node of candidates) {
      if(!(node instanceof HTMLElement) || !node.getClientRects().length || getComputedStyle(node).visibility!=='visible') continue;
      if(!node.matches('a[href*="/balance"],a[href*="/wallet"],[data-testid*="balance" i],[class*="balance" i],[class*="wallet" i]') &&
        !node.querySelector('[alt*="dcoin" i],[title*="dcoin" i],[class*="coin" i],[src*="coin" i],use[href*="coin" i]')) continue;
      const m=node.innerText.replace(/\s+/g,' ').trim().match(/^(?:(?:баланс|balance)\s*:?\s*)?(\d{1,3}(?: \d{3})+|\d{1,10})(?:[.,](\d{1,2}))?\s*(?:dcoins?|дкоин(?:ов|а)?)?$/i);
      if(m) found.push(Number(m[1].replaceAll(' ',''))*100+Number((m[2]||'').padEnd(2,'0')));
    }
    return [...new Set(found)];
  });
  return amounts.length===1 ? amounts[0] : null;
}

async function redeemOnPage(page,face,activation) {
  if(face!==activation.expected) return {result:'PREVIEW',face};
  const before=await wallet(page);
  if(before===null) return {result:'WALLET_UNAVAILABLE'};
  if((await cardActions(page))?.face!==face) return {result:'LAYOUT_CHANGED'};
  if(!await activation.authorize(face,before)) return {result:'ORDER_CHANGED'};
  // The order lookup may take seconds. Recheck the live page before clicking once.
  const view=await inspect(page);
  if(view.result || success.test(await page.locator('body').innerText({timeout:1000}))) return {result:'UNKNOWN'};
  const current=await cardActions(page);
  if(current?.face!==face || await wallet(page)!==before || !previewPage(page.url())) return {result:'UNKNOWN'};
  await current.action.click({timeout:2000});
  const until=Date.now()+7000;
  let confirmed=false, after=null, stable=0;
  do {
    await pause(250);
    const url=new URL(page.url());
    if(url.origin!==origin || !/^\/profile\/dcard(?:\/activate)?\/?$/.test(url.pathname)) break;
    const text=await page.locator('body').innerText({timeout:1000});
    if(loginOrChallenge(text) || /ошибка|не удалось|уже активирован|already redeemed|activation failed/i.test(text)) break;
    if(success.test(text)) confirmed=true;
    after=await wallet(page);
    if(after!==null && after!==before && after!==before+face) break;
    stable=confirmed && after===before+face ? stable+1 : 0;
    if(stable>=2) return {result:'REDEEMED',face,after};
  } while(Date.now()<until);
  return {result:'UNKNOWN',face,after};
}

export async function previewOnPage(page,code,activation) {
  const form=await entry(page);
  if(form.result) return form;
  if(!previewPage(page.url())) return {result:'UNKNOWN'};
  await form.box.fill(code,{timeout:1800});
  const before=await inspect(page);
  if(before.result) return before;
  if(choice.test(before.text) || readPreview(before.text) || !previewPage(page.url()) ||
    await form.box.inputValue({timeout:1000})!==code) return {result:'UNKNOWN'};
  // Continue only. A gift link, Enter key or generic submit is never used.
  await form.next.click({timeout:2000});
  const until=Date.now()+6500;
  let last;
  do {
    await pause(300);
    const view=await inspect(page);
    if(view.result) return view;
    let result=readPreview(view.text);
    if(!result) {
      const panel=await cardActions(page);
      if(panel) result={result:'PREVIEW',face:panel.face};
    }
    if(result && last?.result===result.result && last?.face===result.face) {
      if(result.result==='PREVIEW' && activation) return redeemOnPage(page,result.face,activation);
      return result;
    }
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
        if(pages.length>1) return {result:'MULTIPLE_TABS'};
        if(!pages.length) return {result:'SIGN_IN_REQUIRED'};
        const page=pages[0];
        const check=await checkLoginPage(page);
        if(check!=='FORM_READY') return {result:check};
        const state=await ownState(page.context());
        return state?{result:'CONNECTED',state}:{result:'SIGN_IN_REQUIRED'};
      } finally {
        // Detach from CDP. The owner can correct the page and retry in the
        // same Live View session until it expires or manageDcard closes it.
        await browser?.close().catch(()=>{});
      }
    },
    async check(state,code,activation) {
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
        const answer=await previewOnPage(page,code,activation);
        if(['PREVIEW','REDEEMED'].includes(answer.result)) answer.state=await ownState(context).catch(()=>null);
        return answer;
      } finally {
        await close(id);
        await browser?.close().catch(()=>{});
      }
    }
  };
}
