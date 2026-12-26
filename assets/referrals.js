// Studio referrals only. Direct visits without a referral never send an analytics event.
(() => {
  'use strict';
  const key = 'formis.ref.v1';
  const windowMs = 30 * 86400000;
  const path = location.pathname.match(/^\/r\/([a-z0-9-]{2,32}(?:\/[a-z0-9-]{2,32})?)\/?$/i)?.[1]?.toLowerCase();
  if (path) {
    try { history.replaceState(history.state, '', '/' + location.search + location.hash); } catch {}
  }
  if (navigator.globalPrivacyControl || navigator.doNotTrack === '1') return;

  let current;
  function saved() {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      if (value?.expires > Date.now() && value.visit && value.browser) return value;
      if (value) localStorage.removeItem(key);
    } catch {}
    return current?.expires > Date.now() ? current : null;
  }
  if (!path && !saved()) return;

  async function send(body, timeout = 4500) {
    const res = await fetch('/api/referrals', {
      method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout), referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error'
    });
    if (res.status === 404 || res.status === 405) return {direct:true};
    if (!res.ok) throw new Error('Referral request failed');
    return res.json();
  }

  let pending;
  function start() {
    if (!path || document.visibilityState !== 'visible') return Promise.resolve();
    if (!pending) pending = (async () => {
      const browser = saved()?.browser || crypto.randomUUID();
      const {visit} = await send({op:'visit',path,browser});
      if (!visit) return;
      current = {browser,visit,expires:Date.now()+windowMs};
      try { localStorage.setItem(key, JSON.stringify(current)); } catch {}
    })().catch(() => {});
    return pending;
  }
  if (path) {
    let timer;
    const schedule = () => {
      clearTimeout(timer);
      if (document.visibilityState === 'visible') timer = setTimeout(start, 700);
    };
    document.addEventListener('visibilitychange', schedule);
    schedule();
  }

  let opened;
  async function open() {
    await start();
    const visit = saved()?.visit;
    if (!visit || visit === opened) return;
    opened = visit;
    try { await send({op:'open',visit}); } catch { opened = null; }
  }

  async function order(fields) {
    await start();
    const visit = saved()?.visit;
    if (!visit) return window.FormisStudio.post(fields);
    let result;
    try {
      result = await send({op:'order',visit,fields},55000);
    } catch {
      // The request may already have reached the order service.
      throw new Error('order_unknown');
    }
    if (result.direct === true) return window.FormisStudio.post(fields);
    if (!result.ok || !result.code) throw new Error('order_unknown');
    return result;
  }
  window.FormisReferrals = Object.freeze({open,order});
})();
