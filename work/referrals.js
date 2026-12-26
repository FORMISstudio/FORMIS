// Owner-only referral dashboard in FORMIS Work.
(() => {
  'use strict';
  const {make, button, t, icon, rpc, copyButton, copyText, locale, config} = window.FPI;
  const urlFor = path => new URL('/r/' + path, config.siteUrl).href;
  const slug = /^[a-z0-9][a-z0-9-]{0,30}[a-z0-9]$/;
  const small = 'btn btn--sm';
  const ghost = small + ' btn--ghost';
  const date = new Intl.DateTimeFormat(locale, {timeZone:'Europe/Kyiv', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'});
  const number = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale,{style:'percent',maximumFractionDigits:1});
  const measures = [
    ['visits','Link visits'],['visitors','Unique visitors'],['forms','Form opens'],
    ['orders','Order requests'],['deposits','Deposits received'],['paid','Paid orders']
  ];

  function select(label, options, chosen, onChange) {
    const node = make('select','input select');
    node.setAttribute('aria-label',t(label));
    for (const [value,text] of options) node.add(new Option(text,value));
    node.value = chosen;
    node.onchange = () => onChange(node.value);
    return node;
  }

  function linkEditor(aliases, chosen, onCreate, close) {
    const form = make('form','ref-editor');
    const person = make('input','input');
    const source = make('input','input');
    const preview = make('output','ref-preview');
    const error = make('p','notice notice--error');
    const fields = make('div','ref-fields');
    const suggestions = make('datalist');
    suggestions.id = 'ref-staff';
    aliases.forEach(alias => suggestions.append(new Option(alias,alias)));
    person.setAttribute('list',suggestions.id);
    person.value = chosen;
    person.required = true;
    for (const [input,label,placeholder] of [[person,'Staff alias','alex'],[source,'Source (optional)','twitch']]) {
      input.maxLength = 32;
      input.autocomplete = 'off';
      input.autocapitalize = 'none';
      input.spellcheck = false;
      input.placeholder = placeholder;
      const field = make('label','field');
      field.append(make('span','label',t(label)),input);
      fields.append(field);
    }
    const actions = make('div','ref-actions');
    const submit = button(t('Create link'),small);
    submit.type = 'submit';
    if (close) actions.append(button(t('Cancel'),ghost,close));
    actions.append(submit);
    error.hidden = true;
    error.setAttribute('role','alert');
    form.append(make('h2','view__title',t('New link')),
      make('p','hint',t('Use the same alias for each of the person’s channels. Leave the source blank for a general link.')),
      fields,suggestions,preview,error,actions);
    const clean = input => input.value.trim().toLowerCase();
    function showPath() {
      error.hidden = true;
      const parts = [clean(person),clean(source)];
      const valid = slug.test(parts[0]) && (!parts[1] || slug.test(parts[1]));
      preview.textContent = valid ? urlFor(parts.filter(Boolean).join('/'))
        : t('Use 2–32 Latin letters, numbers or hyphens. Start and end with a letter or number.');
      submit.disabled = !valid;
    }
    form.oninput = showPath;
    form.onsubmit = async event => {
      event.preventDefault();
      if (submit.disabled) return;
      const path = [clean(person),clean(source)].filter(Boolean).join('/');
      const result = await onCreate(path);
      if (result === 'duplicate') {
        error.textContent = t('This link already exists.');
        error.hidden = false;
        source.focus();
      }
    };
    showPath();
    return form;
  }

  function overview(row) {
    const summary = make('section','ref-summary');
    const totals = make('dl','ref-totals');
    for (const [key,label] of measures) {
      const item = make('div');
      item.append(make('dt','',t(label)),make('dd','',number.format(row[key])));
      totals.append(item);
    }
    const conversion = make('div','ref-conversion');
    const ratio = row.visitors ? row.buyers / row.visitors : 0;
    const progress = make('progress');
    progress.max = 1;
    progress.value = ratio;
    progress.setAttribute('aria-label',t('Visit to request'));
    conversion.append(make('span','',t('Visit to request')),progress,
      make('strong','',row.visitors ? percent.format(ratio) : '—'));
    summary.append(totals,conversion);
    return summary;
  }

  function definitions() {
    const details = make('details','ref-notes');
    details.append(make('summary','',t('How visits are counted')));
    for (const text of [
      'Each visible link visit counts once. We filter known bots and previews. Unique visitors are counted by browser.',
      'Dates refer to visits in Kyiv time. A request is credited to the last active link in that browser for up to 30 days. Conversion is the share of unique visitors who sent a request.',
      'Form opens count once per visit. Payments count confirmed FORMIS Pay orders per stage. Direct edits in Sheets are excluded.',
      'Pause stops tracking. The homepage stays available.'
    ]) details.append(make('p','hint',t(text)));
    return details;
  }

  async function copyForOutreach(url) {
    if (navigator.clipboard?.write && window.ClipboardItem) {
      // Leave the globe outside the link. Telegram may strip formatting covering the entire message.
      const link = make('a','',new URL(url).hostname);
      link.href = url;
      try {
        await navigator.clipboard.write([new ClipboardItem({
          'text/html':new Blob(['🌐 ',link.outerHTML],{type:'text/html'}),
          'text/plain':new Blob([url],{type:'text/plain'})
        })]);
        return 'Copied';
      } catch {
        // Some browsers support only plain text. Keep the referral path intact.
      }
    }
    return await copyText(url) ? 'Full URL copied' : 'Select and copy';
  }

  function outreachButton(url, address) {
    const node = button('','ref-mail');
    const label = make('span','',t('Copy for outreach'));
    const feedback = make('span');
    feedback.setAttribute('role','status');
    node.title = t('Paste 🌐 formis.space as a link. Plain text fields receive the full referral URL.');
    node.append(label,feedback);
    let timer;
    node.onclick = async () => {
      if (node.disabled) return;
      node.disabled = true;
      clearTimeout(timer);
      const status = await copyForOutreach(url);
      node.disabled = false;
      if (!node.isConnected) return;
      if (status === 'Select and copy') {
        address.textContent = url;
        const range = document.createRange();
        range.selectNodeContents(address);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      label.classList.add('ref-mail-hidden');
      feedback.textContent = t(status);
      timer = setTimeout(() => {
        feedback.textContent = '';
        label.classList.remove('ref-mail-hidden');
      },2200);
    };
    return node;
  }

  function linksTable(links, update, created) {
    const section = make('section','ref-list');
    section.append(make('h2','view__title',t('Links by source')));
    for (const row of links) {
      const item = make('div','ref-link');
      const info = make('div','ref-info');
      const url = urlFor(row.path);
      const address = make('span','ref-url',url.replace(/^https?:\/\//,''));
      info.append(address);
      const last = row.latest ? t('Last visit') + ' · ' + date.format(new Date(row.latest)) : t('No visits yet');
      info.append(make('span','hint',row.active ? last : t('Paused') + ' · ' + last));
      if (row.path === created) info.prepend(make('span','ref-new',t('Link created')));
      const counts = make('dl','ref-counts');
      for (const [key,label] of [measures[0],measures[3],measures[5]]) {
        const pair = make('div');
        pair.append(make('dt','',t(label)),make('dd','',number.format(row[key])));
        counts.append(pair);
      }
      const actions = make('div','ref-actions');
      if (row.active) actions.append(copyButton(url,t('Copy'),ghost),outreachButton(url,address));
      const toggle = button(t(row.active ? 'Pause link' : 'Resume link'), 'ref-toggle',
        () => update(row.active ? 'pause' : 'resume',row.path));
      actions.append(toggle);
      item.append(info,counts,actions);
      section.append(item);
    }
    return section;
  }

  function requests(rows, count) {
    const section = make('section','ref-list');
    section.append(make('h2','view__title',t('Latest requests')));
    if (!count) section.append(make('p','hint',t('No requests for these visits yet.')));
    for (const order of rows.slice(0,100)) {
      const record = make('div','ref-request');
      const label = order.paid ? 'Paid' : order.deposit ? 'Deposit paid' : 'New request';
      const state = make('span','status' + (order.paid ? ' status--paid' : ''),t(label));
      record.append(make('strong','','#' + order.number),make('span','',order.path),state,
        make('time','hint',date.format(new Date(order.created_at))));
      section.append(record);
    }
    if (count > 100) section.append(make('p','hint',t('The 100 most recent requests are shown.')));
    return section;
  }

  window.ReferralAdmin = async (view, alive) => {
    let days = 30, person = '', path = '', created = '', editing = false, busy = false;
    let data;
    const notice = make('p','notice notice--error');
    notice.setAttribute('role','alert');
    notice.hidden = true;
    view.append(notice,make('p','loading',t('Loading…')));

    async function load(action = 'stats', target = '', period = days) {
      if (busy) return;
      busy = true;
      view.inert = true;
      view.setAttribute('aria-busy','true');
      notice.hidden = true;
      try {
        const result = await rpc('admin_referrals',{p_action:action,p_path:target,p_days:period});
        if (!alive()) return;
        if (result?.error === 'duplicate') return 'duplicate';
        if (!result?.totals) throw new Error();
        data = result;
        days = period;
        created = action === 'create' ? target : '';
        if (created) {
          editing = false;
          person = target.split('/')[0];
          path = '';
        }
        render();
      } catch (err) {
        if (!data) throw err;
        if (!alive()) return;
        if (err.status === 401 || err.status === 403 || err.code === '42501') {
          view.replaceChildren(make('p','hint',t('Not found or no access.')));
          return;
        }
        notice.textContent = t('Could not update links. Refresh to check the result.');
        notice.hidden = false;
        notice.scrollIntoView({block:'nearest'});
      } finally {
        busy = false;
        view.inert = false;
        view.removeAttribute('aria-busy');
      }
    }

    function render() {
      const {links,people,totals,orders} = data;
      view.replaceChildren(notice);
      const editor = () => linkEditor(people.map(p=>p.person), person, value=>load('create',value),
        links.length ? () => { editing = false; render(); } : null);
      if (!links.length) {
        const starter = make('div','ref-starter');
        const guide = make('aside','ref-example');
        guide.append(icon('external'),make('strong','',t('Links by source')),
          make('p','hint',t('Create a link, copy it and give it to the employee. Visits and requests will appear here.')));
        starter.append(editor(),guide);
        view.append(starter);
        return;
      }
      const filtered = links.filter(row => !person || row.person === person);
      const selection = filtered.find(row=>row.path === path);
      const metrics = selection || people.find(row=>row.person === person) || totals;
      const controls = make('div','ref-controls');
      const scope = select('All staff',[['',t('All staff')],...people.map(p=>[p.person,p.person])],person,
        value=>{person=value; path=''; render();});
      const channels = select('All sources',[['',t('All sources')],...filtered.map(l=>
        [l.path,person ? l.path.split('/')[1] || t('General link') : l.path])],path,
        value=>{path=value; render();});
      const range = select('Visit period',[1,7,30,90,180].map(d=>[d,d===1 ? t('Today in Kyiv') : t('Last {days} days',{days:d})]),
        days,value=>{range.value = days; load('stats','',Number(value));});
      const refresh = button(t('Refresh'),ghost,()=>load());
      const add = button(t('New link'),small,()=>{
        editing = true;
        render();
        view.querySelector('.ref-editor input').focus();
      });
      add.prepend(icon('plus'));
      controls.append(scope,channels,range,refresh);
      if (!editing) controls.append(add);
      view.append(controls);
      if (editing) view.append(editor());
      const relevant = orders.filter(o=>path ? o.path===path : !person || o.path.split('/')[0]===person);
      view.append(overview(metrics),definitions(),linksTable(selection ? [selection] : filtered,load,created),
        requests(relevant,metrics.orders));
    }
    await load();
  };
})();
