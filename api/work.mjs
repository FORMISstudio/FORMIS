// Only the studio owner can issue Work accounts. Never accept a role, ticket or caller id from the client.
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const reply = (status, error) => Response.json(error ? {error} : {ok:true}, {
  status, headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
});

export function createWork(env, http=fetch) {
  return async request => {
    if (request.method!=='POST') return reply(405,'method');
    if (!env.FORMIS_ORIGIN || request.headers.get('origin')!==env.FORMIS_ORIGIN) return reply(403,'forbidden');
    const token = request.headers.get('authorization');
    if (!/^Bearer [A-Za-z0-9._-]{32,6000}$/.test(token || '')) return reply(401,'session');
    if (request.headers.get('content-type')?.split(';')[0]!=='application/json' ||
        Number(request.headers.get('content-length'))>4096) return reply(400,'invalid');
    const input = await request.json().catch(()=>null);
    const email = typeof input?.email==='string' ? input.email.trim().toLowerCase() : '';
    const name = typeof input?.name==='string' ? input.name.trim() : '';
    const password = input?.password;
    if (!name || name.length>64 || email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        typeof password!=='string' || password.trim().length<12 || Buffer.byteLength(password)>72) return reply(400,'invalid');

    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    if (!key || !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(env.SUPABASE_URL)) return reply(503,'config');
    const headers = {apikey:key,'Content-Type':'application/json'};
    if (!key.startsWith('sb_secret_')) headers.Authorization='Bearer '+key;
    const call = (path,body) => http(env.SUPABASE_URL+path,{
      method:body ? 'POST':'GET', redirect:'error', signal:AbortSignal.timeout(6500),
      headers:body ? headers : {...headers,Authorization:token}, body:body && JSON.stringify(body)
    });
    try {
      const auth = await call('/auth/v1/user');
      if (!auth.ok) return reply(auth.status>=500 ? 503 : 401,'session');
      const {id} = await auth.json();
      if (!uuid.test(id)) return reply(401,'session');
      const check = await call('/rest/v1/rpc/formis_work_prepare',{p_owner:id,p_email:email,p_name:name});
      if ([401,403].includes(check.status)) return reply(403,'forbidden');
      if (!check.ok) return reply(503,'config');
      const ticket = await check.json();
      if (ticket===null) return reply(409,'exists');
      if (!uuid.test(ticket)) return reply(503,'config');
      const created = await call('/auth/v1/admin/users',{
        email,password,email_confirm:true,user_metadata:{formis_work_ticket:ticket}
      });
      if (!created.ok) {
        const detail = await created.json().catch(()=>null);
        if (['email_exists','user_already_exists'].includes(detail?.error_code)) return reply(409,'exists');
        if ([400,422].includes(created.status)) return reply(400,'invalid');
        return reply(503,'unknown');
      }
      return reply(201);
    } catch {
      // A timed-out Auth call could have committed. Do not retry or log credentials.
      return reply(503,'unknown');
    }
  };
}
export default {fetch:createWork(process.env)};
