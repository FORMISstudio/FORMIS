(() => {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const list = $('#documents');
  const search = $('#search');
  const toggle = $('#toggle');
  const language = $('#language');
  const content = $('#content');
  const title = $('#title');
  const next = $('#next');
  const share = $('#share');
  const linkField = $('#share-url');
  const names = { en: 'English', ru: 'Русский', uk: 'Українська' };
  const ui = {
    en: {
      groups: ['Getting started', 'Payments', 'Help & policies'],
      back: 'Back to site', search: 'Search docs', documents: 'All documents', language: 'Language',
      empty: 'No documents found', clear: 'Clear search', copy: 'Copy link', copied: 'Link copied',
      missing: 'Document not found', choose: 'Choose another document from the list.',
      error: 'Unable to load the documents.', retry: 'Try again'
    },
    ru: {
      groups: ['С чего начать', 'Оплата', 'Помощь и условия'],
      back: 'На главную', search: 'Поиск по документам', documents: 'Все документы', language: 'Язык',
      empty: 'Ничего не найдено', clear: 'Сбросить поиск', copy: 'Скопировать ссылку', copied: 'Ссылка скопирована',
      missing: 'Документ не найден', choose: 'Выберите другой документ из списка.',
      error: 'Не удалось загрузить документы.', retry: 'Повторить'
    },
    uk: {
      groups: ['З чого почати', 'Оплата', 'Допомога та умови'],
      back: 'На головну', search: 'Пошук у документах', documents: 'Усі документи', language: 'Мова',
      empty: 'Нічого не знайдено', clear: 'Скинути пошук', copy: 'Копіювати посилання', copied: 'Посилання скопійовано',
      missing: 'Документ не знайдено', choose: 'Виберіть інший документ зі списку.',
      error: 'Не вдалося завантажити документи.', retry: 'Спробувати ще раз'
    }
  };

  // Keep the original title-based links. New sheet rows appear under Help automatically.
  const menu = [
    ['how-to-order-a-website', 0, 'order', 'Ordering a website', 'Как заказать сайт', 'Як замовити сайт'],
    ['what-to-prepare-before-ordering', 0, 'prepare', 'What to prepare', 'Что подготовить', 'Що підготувати'],
    ['order-stages', 0, 'stages', 'Order stages', 'Этапы заказа', 'Етапи замовлення'],
    ['how-to-use-your-site', 0, 'website', 'Using your website', 'Как запустить сайт', 'Як запустити сайт'],
    ['how-to-pay-ukraine', 1, 'card', 'Ukraine', 'Украина', 'Україна'],
    ['how-to-pay-russia', 1, 'gift', 'Russia', 'Россия', 'Росія'],
    ['how-to-pay-all-countries', 1, 'globe', 'All countries', 'Все страны', 'Усі країни'],
    ['faq', 2, 'help', 'FAQ', 'Частые вопросы', 'Часті запитання'],
    ['terms-of-work', 2, 'file', 'Terms of work', 'Условия работы', 'Умови роботи'],
    ['privacy-policy', 2, 'privacy', 'Privacy policy', 'Политика конфиденциальности', 'Політика конфіденційності']
  ];
  const labels = { English: 'en', 'Русский': 'ru', 'Українська': 'uk' };
  let documents = [];
  let current;
  let preferred = preferredLanguage();
  let lang = preferred;
  let copyTimer;

  function preferredLanguage() {
    const requested = new URLSearchParams(location.search).get('lang');
    if (Object.hasOwn(names, requested)) return requested;
    try {
      const saved = localStorage.getItem('formis.docs.lang');
      if (Object.hasOwn(names, saved)) return saved;
    } catch {}
    const browser = navigator.language.split('-')[0];
    return Object.hasOwn(names, browser) ? browser : 'en';
  }

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text != null) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function icon(id) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS(svg.namespaceURI, 'use');
    use.setAttribute('href', '#' + id);
    svg.setAttribute('aria-hidden', 'true');
    svg.append(use);
    return svg;
  }

  function versions(text) {
    const parts = text.replace(/\r\n?/g, '\n').trim().split(/^\s*⸻\s*$/m);
    const result = {};
    for (const part of parts) {
      const [first, ...lines] = part.trim().split('\n');
      const key = labels[first.trim()];
      if (!Object.hasOwn(labels, first.trim()) || result[key]) return { en: text };
      result[key] = lines.join('\n').trim();
    }
    return result;
  }

  function catalogue(rows) {
    const entries = [];
    const seen = new Set();
    for (const row of rows) {
      if (!row.title?.trim() || !row.text?.trim()) continue;
      const base = row.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'guide';
      let slug = base;
      let suffix = 2;
      while (seen.has(slug)) slug = base + '-' + suffix++;
      seen.add(slug);
      const index = menu.findIndex(([id]) => id === slug);
      const [, group, symbol, en, ru, uk] = menu[index] || [slug, 2, 'file', row.title, row.title, row.title];
      entries.push({ slug, group, symbol, label: { en, ru, uk }, title: row.title, text: versions(row.text),
        rank: index < 0 ? menu.length : index });
    }
    if (!entries.length) throw new Error('No guides');
    return entries.sort((a, b) => a.rank - b.rank);
  }

  function route() {
    try { return decodeURIComponent(location.hash.slice(1)); } catch { return ''; }
  }

  function setLabels() {
    const t = ui[lang];
    document.documentElement.lang = lang;
    language.setAttribute('aria-label', t.language);
    const available = current ? Object.keys(current.text) : [lang];
    language.replaceChildren(...available.map(code => new Option(names[code], code)));
    language.value = lang;
    $('.language').hidden = available.length < 2;
    $('#language-label').textContent = names[lang];
    $('.back span').textContent = t.back;
    $('#toggle span').textContent = t.documents;
    list.setAttribute('aria-label', t.documents);
    search.placeholder = t.search;
    search.setAttribute('aria-label', t.search);
    $('#no-results p').textContent = t.empty;
    $('#no-results button').textContent = t.clear;
    linkField.setAttribute('aria-label', t.copy);
    resetCopy();
  }

  function renderList() {
    const query = search.value.toLowerCase().trim();
    const groups = ui[lang].groups.map(label => {
      const section = node('section', null, 'group');
      section.append(node('h2', label));
      return section;
    });
    for (const doc of documents) {
      const searchable = [doc.title, ...Object.values(doc.label), ...Object.values(doc.text)];
      if (query && !searchable.some(s => s.toLowerCase().includes(query))) continue;
      const a = node('a', null, 'doc-link');
      a.href = '#' + encodeURIComponent(doc.slug);
      a.append(icon(doc.symbol), node('span', doc.label[lang]));
      if (doc === current) a.setAttribute('aria-current', 'page');
      groups[doc.group].append(a);
    }
    list.replaceChildren(...groups.filter(g => g.childElementCount > 1));
    $('#no-results').hidden = !!list.childElementCount;
  }

  function paragraph(text) {
    const p = node('p');
    const label = text.match(/^([^:]{1,46}:)\s+(.+)$/);
    if (label) p.append(node('strong', label[1]), ' ' + label[2]);
    else p.textContent = text;
    return p;
  }

  // The public spreadsheet contains plain text, never HTML. Preserve every paragraph.
  function renderText(doc) {
    const fragment = document.createDocumentFragment();
    const lines = doc.text[lang].split('\n').map(line => line.trimEnd());
    let ol, item, answer;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) { ol = item = answer = null; continue; }
      const step = line.match(/^(\d+)\.\s+(.+)$/);
      if (step) {
        if (!ol) {
          ol = node('ol');
          fragment.append(ol);
        }
        item = node('li');
        item.value = Number(step[1]);
        item.dataset.number = step[1];
        const described = /^\s+\S/.test(lines[i + 1] || '');
        item.append(described ? node('strong', step[2]) : document.createTextNode(step[2]));
        ol.append(item);
      } else if (item && /^\s/.test(lines[i])) {
        item.append(paragraph(line));
      } else if (doc.slug === 'faq' && line.endsWith('?') && !lines[i - 1] && lines[i + 1]) {
        answer = node('details');
        answer.open = !fragment.childElementCount;
        answer.append(node('summary', line));
        fragment.append(answer);
      } else if (answer) {
        answer.append(paragraph(line));
      } else {
        ol = item = null;
        const isHeading = /^(Step|Шаг|Крок) \d+:/i.test(line)
          || (line.length < 95 && !/[.:!?]$/.test(line) && !lines[i - 1]);
        fragment.append(isHeading ? node('h2', line) : paragraph(line));
      }
    }
    content.replaceChildren(fragment);
  }

  function articleLanguage(doc) {
    if (!doc || doc.text[preferred]) return preferred;
    if (preferred === 'ru' && doc.text.uk) return 'uk';
    if (preferred === 'uk' && doc.text.ru) return 'ru';
    return Object.keys(doc.text)[0];
  }

  function display(move = false) {
    const id = route();
    current = id ? documents.find(doc => doc.slug === id) : documents[0];
    lang = articleLanguage(current);
    setLabels();
    renderList();
    const t = ui[lang];
    const heading = !current ? t.missing : lang === 'en' ? current.title
      : current.group === 1 ? (lang === 'uk' ? 'Як оплатити' : 'Как оплатить') + ' · ' + current.label[lang]
      : current.label[lang];
    document.title = heading + ' — FORMIS Docs';
    title.textContent = heading;
    $('#category').textContent = current ? t.groups[current.group] : 'FORMIS Docs';
    $('.reader-footer').hidden = !current;
    content.removeAttribute('aria-busy');
    if (current) {
      renderText(current);
      const following = documents[(documents.indexOf(current) + 1) % documents.length];
      next.href = '#' + encodeURIComponent(following.slug);
      next.querySelector('span').textContent = following.label[lang];
      next.hidden = documents.length === 1;
    } else {
      content.replaceChildren(paragraph(t.choose));
    }
    if (move) {
      window.scrollTo(0, 0);
      title.focus({ preventScroll: true });
      const active = list.querySelector('[aria-current]');
      if (active) {
        const directory = $('#directory');
        if (active.offsetTop + active.offsetHeight > directory.scrollTop + directory.clientHeight ||
            active.offsetTop < directory.scrollTop) {
          directory.scrollTop = active.offsetTop - directory.clientHeight / 2;
        }
      }
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        content.animate([{ opacity: .4, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 200 });
      }
    }
  }

  function resetCopy() {
    clearTimeout(copyTimer);
    linkField.hidden = true;
    share.querySelector('use').setAttribute('href', '#link');
    share.querySelector('span').textContent = ui[lang].copy;
  }

  share.addEventListener('click', async () => {
    const url = new URL('/doc', location.origin);
    url.hash = current.slug;
    url.searchParams.set('lang', lang);
    resetCopy();
    try {
      await navigator.clipboard.writeText(url.href);
      share.querySelector('use').setAttribute('href', '#check');
      share.querySelector('span').textContent = ui[lang].copied;
      copyTimer = setTimeout(resetCopy, 1800);
    } catch {
      linkField.value = url.href;
      linkField.hidden = false;
      linkField.focus();
      linkField.select();
    }
  });

  function go() {
    toggle.setAttribute('aria-expanded', 'false');
    search.value = '';
    display(true);
  }

  language.addEventListener('change', () => {
    preferred = language.value;
    try { localStorage.setItem('formis.docs.lang', preferred); } catch {}
    const url = new URL(location.href);
    url.searchParams.set('lang', preferred);
    history.replaceState(null, '', url);
    display(true);
  });
  search.addEventListener('input', renderList);
  search.addEventListener('keydown', event => {
    if (event.key === 'Enter') list.querySelector('a')?.click();
  });
  $('#no-results button').addEventListener('click', () => {
    search.value = '';
    renderList();
    search.focus();
  });
  toggle.addEventListener('click', () => {
    toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'));
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true' && !search.value) {
      toggle.setAttribute('aria-expanded', 'false');
      toggle.focus();
    }
  });
  list.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (link && link.hash === location.hash && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
      go();
    }
  });
  window.addEventListener('hashchange', () => {
    if (documents.length) go();
  });

  async function load() {
    content.setAttribute('aria-busy', 'true');
    content.replaceChildren();
    // Show the bundled public guides immediately. Only a valid live sheet can supersede them.
    const live = Promise.resolve().then(() => window.FormisStudio.loadSheet('guides'))
      .then(catalogue).catch(() => null);
    const bundled = fetch('/doc/guides.json', { cache: 'no-cache' })
      .then(response => response.ok ? response.json() : [])
      .then(catalogue).catch(() => null);
    let liveReady = false;
    await Promise.all([
      bundled.then(rows => {
        if (!rows || liveReady) return;
        documents = rows;
        display();
      }),
      live.then(rows => {
        if (!rows) return;
        liveReady = true;
        if (JSON.stringify(rows) === JSON.stringify(documents)) return;
        documents = rows;
        display();
      })
    ]);
    if (!documents.length) {
      setLabels();
      content.removeAttribute('aria-busy');
      const retry = node('button', ui[lang].retry, 'retry');
      retry.addEventListener('click', load);
      content.replaceChildren(paragraph(ui[lang].error), retry);
    }
  }
  load();
})();
