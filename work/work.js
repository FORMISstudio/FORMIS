(() => {
  'use strict';
  const {auth, rpc, make, button, icon, inputRow, t, langSwitch, configProblem, copyButton} = window.FPI;
  const bar = document.getElementById('bar');
  const app = document.getElementById('app');
  const offline = 'Could not reach Work. Please try again.';
  const denied = 'This account has no access to Work.';
  const setup = 'Work is not configured yet. Run work.sql in Supabase.';
  const uncertain = 'Could not confirm creation. Refresh the team list before trying again.';
  const invalid = 'Check the name, email and password (12 characters minimum, up to 72 bytes).';
  const small = 'btn btn--sm';
  const ghost = small+' btn--ghost';
  let identity;

  function brand() {
    const mark = make('img','work-brand');
    mark.src = '/work/logo.png';
    mark.alt = 'FORMIS Work';
    mark.width = 2037;
    mark.height = 366;
    mark.draggable = false;
    return mark;
  }

  function alertBox(message='') {
    const note = make('p','notice notice--error',message);
    note.setAttribute('role','alert');
    note.hidden = !message;
    return note;
  }

  function field(name, label, type, placeholder, autocomplete) {
    const box = make('div','field');
    const caption = make('label','label',t(label));
    const control = make('input','input');
    Object.assign(control,{id:'work-'+name,name,type,required:true,placeholder,autocomplete});
    caption.htmlFor = control.id;
    const symbol = {email:'email',password:'lock',text:'users'}[type];
    let toggle;
    if (type==='password') {
      toggle = button('','input-action',()=> {
        control.type = control.type==='password' ? 'text' : 'password';
        update();
      });
      function update() {
        const masked = control.type==='password';
        toggle.replaceChildren(icon(masked ? 'eye' : 'hidden'));
        toggle.setAttribute('aria-label',t(masked ? 'Show password' : 'Hide password'));
      }
      update();
    }
    box.append(caption,inputRow(control,symbol,toggle));
    return {box,control};
  }

  function card(title,subtitle) {
    const stage = make('div','stage');
    const panel = make('section','card card--auth');
    const banner = make('div','banner');
    const wordmark = brand();
    wordmark.classList.add('wordmark');
    banner.append(wordmark);
    const body = make('div','panel__body');
    body.append(make('h1','panel__title',title),make('p','hint',subtitle));
    panel.append(banner,body);
    stage.append(panel);
    app.replaceChildren(stage);
    return body;
  }

  function signedOut(message='') {
    document.body.classList.remove('dashboard');
    identity = null;
    const home = make('a','back-link');
    home.href='/';
    home.append(icon('back'),'formis.space');
    bar.replaceChildren(home,langSwitch());
    document.title = t('Sign in')+' · FORMIS Work';
    const body = card(t('Team sign-in'),t('Use the account provided by the studio.'));
    const form = make('form','login-form');
    const email = field('email','Email','email','name@example.com','username');
    const pass = field('password','Password','password','••••••••','current-password');
    const error = alertBox(message);
    const submit = button(t('Sign in'),'btn btn--next');
    submit.type='submit';
    form.append(email.box,pass.box,error,submit);
    body.append(form);
    form.onsubmit = async e => {
      e.preventDefault();
      if (submit.disabled) return;
      error.hidden = true;
      submit.disabled = true;
      try {
        if (configProblem()) throw new Error();
        await auth.signIn(email.control.value.trim(),pass.control.value);
        pass.control.value='';
        await enter();
      } catch (err) {
        error.textContent = t([400,401,422].includes(err.status) ? 'Check your email and password.' : offline);
        error.hidden = false;
      } finally { submit.disabled = false; }
    };
  }

  function leave(message='') {
    auth.signOut();
    history.replaceState(null,'',location.pathname+location.search);
    signedOut(message);
  }

  function errorMessage(err) {
    return err?.code==='PGRST202' ? t(setup) : t(offline);
  }

  async function enter() {
    try {
      identity = await rpc('work_account',{p_action:'me'});
      if (!['admin','employee'].includes(identity?.role)) return leave(t(denied));
      const admin = identity.role==='admin';
      document.body.classList.toggle('dashboard',admin);
      const who = make('div','identity');
      who.append(make('span','user-email',auth.session.email),button(t('Sign out'),'logout',()=>leave()));
      bar.replaceChildren(admin ? brand() : make('span'),who,langSwitch());
      if (admin) render();
      else {
        document.title = 'FORMIS Work';
        card(t('Hello, {name}',{name:identity.name}),t('Your account is active. Your work tools will appear here.'));
      }
    } catch(err) {
      if (err.status===401 || !auth.session) return leave();
      const body = card('FORMIS Work',errorMessage(err));
      body.append(button(t('Try again'),'btn',enter),button(t('Sign out'),ghost,()=>leave()));
    }
  }

  function accountEditor(done, cancel) {
    const form = make('form','member-editor');
    const name = field('name','Name','text',t('Employee name'),'off');
    const email = field('email','Email','email','name@example.com','off');
    const pass = field('password','Password','password',t('At least 12 characters'),'new-password');
    name.control.maxLength = 64;
    email.control.maxLength = 254;
    pass.control.minLength = 12;
    pass.control.maxLength = 72;
    const passwordActions = make('div','pass-actions');
    const copy = copyButton(()=>pass.control.value,t('Copy'),'text-button');
    copy.disabled = true;
    pass.control.oninput = () => {copy.disabled = !pass.control.value;};
    const generate = button(t('Generate'),'text-button',()=>{
      const bytes = crypto.getRandomValues(new Uint8Array(18));
      pass.control.value = 'W!4a'+btoa(String.fromCharCode(...bytes));
      copy.disabled = false;
      pass.control.focus();
    });
    passwordActions.append(generate,copy);
    pass.box.append(passwordActions);
    const fields = make('div','member-fields');
    fields.append(name.box,email.box,pass.box);
    const note = make('p','hint',t('Save the password before creating the account. No email will be sent. Employees have no access to referrals, other accounts or Pay Int.'));
    const alert = alertBox();
    const actions = make('div','member-actions');
    const submit = button(t('Create account'),small);
    submit.type = 'submit';
    actions.append(button(t('Cancel'),ghost,cancel),submit);
    form.append(make('h2','view__title',t('New account')),fields,note,alert,actions);

    form.onsubmit = async e => {
      e.preventDefault();
      if (form.inert) return;
      form.inert = true;
      alert.hidden = true;
      const input = {name:name.control.value.trim(),email:email.control.value.trim(),password:pass.control.value};
      try {
        const token = await auth.accessToken();
        if (!token) return leave();
        const res = await fetch('/api/work',{
          method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
          body:JSON.stringify(input),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(25000)
        });
        if (!form.isConnected) return;
        if (res.status===401 || res.status===403) return leave(t(denied));
        const data = await res.json();
        if (res.ok && data.ok) {
          pass.control.value='';
          return done();
        }
        alert.textContent = t(({invalid,exists:'This email is already in use.',config:setup})[data.error] || uncertain);
        alert.hidden = false;
      } catch {
        alert.textContent = t(uncertain);
        alert.hidden = false;
      } finally { form.inert = false; }
    };
    return form;
  }

  async function accounts(view,alive) {
    const note = alertBox();
    const title = make('div','team-title');
    const list = make('div','team-list');
    const area = make('div','editor-slot');
    const add = button(t('New account'),small,()=>{
      add.hidden = true;
      area.replaceChildren(accountEditor(()=>{ close(); load('list',null,true); },close));
      area.querySelector('input').focus();
    });
    add.prepend(icon('plus'));
    function close() { area.replaceChildren(); add.hidden = false; }
    title.append(make('h1','view__title',t('Team')),add);
    view.replaceChildren(title,area,note,list);

    function row(person) {
      const item = make('div','member');
      const badge = make('span','member-avatar');
      badge.append(icon(person ? 'users' : 'lock'));
      const text = make('div','member-text');
      text.append(make('strong','',person ? person.name : t('You')),
        make('span','hint',person ? person.email : auth.session.email));
      const status = make('span','status'+(!person ? ' status--paid' : ''),
        t(!person ? 'Admin' : person.blocked ? 'Access paused' : 'Employee'));
      item.append(badge,text,status);
      if (person) {
        const action = person.blocked ? 'unblock' : 'block';
        item.append(button(t(person.blocked ? 'Unblock' : 'Block'),'text-button',()=>load(action,person.id)));
      }
      return item;
    }

    async function load(action='list',id=null,created=false) {
      if (view.inert) return;
      view.inert = true;
      note.hidden = true;
      try {
        const members = await rpc('work_account',{p_action:action,p_member:id});
        if (!alive()) return;
        list.replaceChildren(row(null),...members.map(row));
        if (created) {
          note.textContent = t('Account created.');
          note.className = 'notice notice--ok';
          note.hidden = false;
        }
      } catch (err) {
        if (!alive()) return;
        if ([401,403].includes(err.status)) return leave(t(denied));
        note.className = 'notice notice--error';
        note.textContent = created ? t(uncertain) : errorMessage(err);
        note.hidden = false;
        note.append(button(t('Refresh'),'text-button',()=>load()));
      } finally { view.inert = false; }
    }
    await load();
  }

  const sections = [
    {id:'referrals',label:'Referral links',symbol:'external',mount:window.ReferralAdmin},
    {id:'accounts',label:'Accounts',symbol:'users',mount:accounts}
  ];
  async function render() {
    if (identity?.role!=='admin') return;
    const active = sections.find(s=>location.hash==='#/'+s.id) || sections[0];
    document.title = t(active.label)+' · FORMIS Work';
    const shell = make('div','work-shell');
    const tabs = make('nav','work-tabs');
    for (const tab of sections) {
      const link = make('a');
      link.href = '#/'+tab.id;
      link.append(icon(tab.symbol),t(tab.label));
      if (active===tab) link.setAttribute('aria-current','page');
      tabs.append(link);
    }
    const view = make('section','view '+(active.id==='referrals' ? 'refs' : 'accounts'));
    view.setAttribute('aria-label',t(active.label));
    shell.append(tabs,view);
    app.replaceChildren(shell);
    try {
      await active.mount(view,()=>view.isConnected);
    } catch(err) {
      if (!view.isConnected) return;
      if ([401,403].includes(err.status)) return leave(t(denied));
      view.replaceChildren(alertBox(errorMessage(err)),button(t('Try again'),ghost,render));
    }
  }

  window.addEventListener('hashchange',render);
  window.addEventListener('storage',event=>{
    if (event.key==='formis.work.session' && (!event.newValue || !event.oldValue)) location.reload();
  });
  window.addEventListener('pageshow',e=>{ if (e.persisted) location.reload(); });
  if (auth.load()) enter();
  else signedOut();
})();
