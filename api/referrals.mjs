// Anonymous event ingestion. The owner reads and manages links from FORMIS Work.
import '../assets/studio.js';
import { mac } from './_lib/providers.mjs';

const linkPattern = /^[a-z0-9][a-z0-9-]{0,30}[a-z0-9](?:\/[a-z0-9][a-z0-9-]{0,30}[a-z0-9])?$/;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const automated = /bot\b|crawler|spider|preview|facebookexternalhit|facebot|whatsapp|telegrambot|discordbot|slackbot|linkedinbot|headlesschrome|lighthouse|unfurl|curl\/|wget\//i;
const response = (body, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
});

async function readRequest(req) {
  const reader = req.body?.getReader();
  if (!reader) throw new Error();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if ((size += value.length) > 16384) throw new Error();
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

// Only forward the normal homepage form. No caller-controlled action, order ID or admin parameters.
function requestFields(input) {
  const limits = { siteType: 32, messenger: 32, username: 64, description: 1500, note: 800, deadline: 64, example: 200, promo: 32 };
  if (input?.website || !['Bio site','Other site'].includes(input?.siteType) ||
      !['Telegram','Viber','Instagram','WhatsApp','Other'].includes(input?.messenger)) return null;
  const fields = { website: '' };
  for (const [key, max] of Object.entries(limits)) {
    const value = input[key] ?? '';
    if (typeof value !== 'string' || value.length > max) return null;
    fields[key] = value.trim();
  }
  return fields.username && fields.description ? fields : null;
}

function events(env, http) {
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(env.SUPABASE_URL) ||
      !env.SUPABASE_SERVICE_ROLE_KEY || !(env.MATCH_KEY?.length >= 32)) throw new Error();
  const headers = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, 'Content-Type': 'application/json' };
  if (!headers.apikey.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + headers.apikey;
  return async (op, a) => {
    const result = await http(env.SUPABASE_URL + '/rest/v1/rpc/formis_ref_event', {
      method: 'POST', headers, body: JSON.stringify({ op, a }), signal: AbortSignal.timeout(3500), redirect: 'error'
    });
    if (!result.ok) throw new Error();
    return result.json();
  };
}

export function createReferrals(env, http = fetch) {
  return async request => {
    const h = request.headers;
    if (request.method !== 'POST') return response({},405);
    if (!env.FORMIS_ORIGIN || h.get('origin') !== env.FORMIS_ORIGIN ||
        h.get('content-type')?.split(';')[0] !== 'application/json') return response({},403);
    let input;
    try { input = await readRequest(request); } catch { return response({},400); }
    if (!['visit','open','order'].includes(input?.op)) return response({},400);
    const { op, visit } = input;
    const direct = () => response(op === 'order' ? { direct: true } : { visit: null });
    if (automated.test(h.get('user-agent') || '') || /prefetch|prerender/i.test(
      [h.get('purpose'),h.get('sec-purpose')].join(' ')) || h.get('sec-gpc') === '1' || h.get('dnt') === '1') return direct();

    let record;
    try {
      record = events(env,http);
      const ip = (h.get('x-vercel-forwarded-for') || h.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
      const bucket = mac(env.MATCH_KEY,'ref/limit/' + op + '/' + Math.floor(Date.now()/60000) + '/' + ip);
      if (op === 'visit') {
        if (typeof input.path !== 'string' || !linkPattern.test(input.path) ||
            typeof input.browser !== 'string' || !uuid.test(input.browser)) return response({},400);
        const visitor = mac(env.MATCH_KEY,'ref/browser/' + input.browser);
        const data = await record('visit',{ path:input.path, visitor, bucket });
        return response({ visit: data?.visit || null });
      }
      if (typeof visit !== 'string' || !uuid.test(visit)) return response({},400);
      if (op === 'open') return response({ ok: await record('open',{visit,bucket}) === true });
      if (await record('begin',{visit,bucket}) !== true) return direct();
    } catch {
      // Nothing has been sent to Orders yet. The normal form can still submit directly.
      return direct();
    }

    const fields = requestFields(input.fields);
    if (!fields) return response({},400);
    const started = Date.now();
    let result;
    try {
      const upstream = await http(globalThis.FormisStudio.config.orderEndpoint, {
        method: 'POST', body: JSON.stringify(fields), signal: AbortSignal.timeout(40000), redirect: 'follow'
      });
      if (!upstream.ok) throw new Error();
      result = await upstream.json();
      if (result?.ok !== true || !/^[1-9]\d{4}$/.test(String(result.code))) throw new Error();
    } catch {
      // Never retry an ambiguous write or tell the browser to create the order again.
      return response({ error: 'unconfirmed' },502);
    }
    const {code,promo,discount,rubPlan} = result;
    const entry = { visit, number:String(code), started };
    // Retry only the idempotent analytics write, never a request to the ordering service.
    try { await record('order',entry); }
    catch { try { await record('order',entry); } catch { console.warn('Referral attribution unavailable'); } }
    return response({ok:true,code,promo,discount,rubPlan});
  };
}

export default {fetch: createReferrals(process.env)};
