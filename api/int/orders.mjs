// One business key per Int project. This endpoint can only issue payment links.
import { createHash } from 'node:crypto';

const properties = new Set(['externalId', 'amount', 'currency', 'client', 'description', 'depositPercent', 'fields']);
const errors = {
  invalid_key: 401, page_inactive: 409, setup_required: 409, currency_mismatch: 409,
  id_conflict: 409, order_changed: 409, order_deleted: 410, order_cancelled: 409,
  invalid_order: 400, order_limit: 409, rate_limited: 429
};

function reply(status, data) {
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
  if (status === 405) headers.Allow = 'POST';
  if (status === 429) headers['Retry-After'] = '60';
  return Response.json(data, { status, headers });
}

async function readOrder(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 16384) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      Object.keys(data).some(key => !properties.has(key))) return null;
  const { externalId, currency, amount, depositPercent, client = '', description = '', fields = {} } = data;
  if (!fields || typeof fields !== 'object' || Array.isArray(fields) || Object.keys(fields).length > 20 ||
      Buffer.byteLength(JSON.stringify(fields)) > 8192) return null;
  for (const [label, value] of Object.entries(fields)) {
    if (!label.trim() || label.length > 60 || /[\x00-\x1f\x7f]/.test(label) ||
        ['__proto__','prototype','constructor'].includes(label) ||
        !['string','boolean','number'].includes(typeof value) ||
        (typeof value === 'number' && !Number.isFinite(value)) ||
        String(value).length > 500 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(String(value))) return null;
  }
  if (typeof externalId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,95}$/.test(externalId) ||
      typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency) ||
      !['string','number'].includes(typeof amount) || !/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(String(amount)) ||
      Number(amount) <= 0 || Number(amount) > 9999999999 ||
      (depositPercent !== undefined && (!Number.isInteger(depositPercent) || depositPercent < 0 || depositPercent > 100)) ||
      typeof client !== 'string' || client.length > 80 || typeof description !== 'string' || description.length > 140 ||
      /[\x00-\x1f\x7f]/.test(client + description)) return null;
  return { externalId, currency, amount: Number(amount).toFixed(2), depositPercent,
    client: client.trim(), description: description.trim(), fields };
}

export function createOrdersApi(env, http = fetch) {
  return async function issue(request) {
    if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' });
    if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || ''))
      return reply(415, { error: 'json_required' });
    const token = /^Bearer (fpi_[a-f0-9]{64})$/.exec(request.headers.get('authorization') || '')?.[1];
    if (!token) return reply(401, { error: 'invalid_key' });
    const order = await readOrder(request).catch(() => null);
    if (!order) return reply(400, { error: 'invalid_order' });
    const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key, FORMIS_ORIGIN: origin } = env;
    if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) || !key || !/^https:\/\/[a-z0-9.-]+$/.test(origin))
      return reply(503, { error: 'unavailable' });
    const headers = { apikey: key, 'Content-Type': 'application/json' };
    if (!key.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + key;
    try {
      const response = await http(url + '/rest/v1/rpc/int_create_order', {
        method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ p_hash: createHash('sha256').update(token).digest('hex'), p_order: order })
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (Object.hasOwn(errors, data.error)) return reply(errors[data.error], { error: data.error });
      if (!/^[a-z0-9-]{3,32}$/.test(data.slug) || !/^[A-Z0-9-]{3,24}$/.test(data.number) ||
          typeof data.created !== 'boolean' || !data.plan) throw new Error();
      return reply(data.created ? 201 : 200, {
        created: data.created, externalId: order.externalId, orderNumber: data.number,
        paymentUrl: origin + '/int/p/' + data.slug + '?order=' + data.number,
        currency: data.plan.currency, total: data.plan.total, due: data.plan.due, phase: data.plan.phase
      });
    } catch {
      return reply(503, { error: 'unavailable' });
    }
  };
}

export default { fetch: createOrdersApi(process.env) };
