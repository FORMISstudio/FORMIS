// Public studio settings shared by the homepage, Docs, Pay and service checks.
(() => {
  'use strict';

  const config = {
    sheets: {
      pricing: '1kp7bSXEfGT-DuPdD8g8U8N_P9Sn95YkCH5HTYPV03Z4',
      reviews: '11L3pRFrOdZsefk7LNERb96tr4-uMbkK149www4NbpwA',
      works: '1PIGR6IhORhHIA7xJDAPFZv8IKL6ys94xYM1reEirn9g',
      guides: '1CqmaXEMdm8mryOhGViVcjk4DUFRIC-GZLaeZw9gxOnk'
    },
    orderEndpoint: 'https://script.google.com/macros/s/AKfycbwT317xHa5NF9fqSABOFfmMmb1ofQPxHUdxTRcMofQySKvo42D85aOHg_hC_CGdmFcamQ/exec',
    assistantEndpoint: 'https://formisai.formisworkk.workers.dev/',
    filesEndpoint: 'https://files.formis.space'
  };

  const sheetCache = {};

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;

    for (let i = 0; i < text.length; i++) {
      const char = text[i];

      if (quoted) {
        if (char === '"' && text[i + 1] === '"') {
          cell += '"';
          i++;
        } else if (char === '"') {
          quoted = false;
        } else {
          cell += char;
        }
      } else if (char === '"') {
        quoted = true;
      } else if (char === ',') {
        row.push(cell);
        cell = '';
      } else if (char === '\n' || char === '\r') {
        if (char === '\r' && text[i + 1] === '\n') i++;
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += char;
      }
    }

    if (cell || row.length) {
      row.push(cell);
      rows.push(row);
    }

    return rows;
  }

  async function loadSheet(name) {
    if (sheetCache[name]) return sheetCache[name];

    const url = `https://docs.google.com/spreadsheets/d/${config.sheets[name]}/gviz/tq?tqx=out:csv`;
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('Sheet request failed');

    const [headers = [], ...rows] = parseCsv(await response.text());
    const keys = headers.map((header) => header.trim().toLowerCase());

    sheetCache[name] = rows
      .map((row) => Object.fromEntries(keys.map((key, index) => [key, (row[index] || '').trim()])))
      .filter((record) => Object.values(record).some(Boolean));

    return sheetCache[name];
  }

  function maskClient(name) {
    const clean = String(name || '').replace(/\s*\(.*\)\s*$/, '').replace(/^@/, '');
    return clean ? `${clean.slice(0, 2)}***` : '—';
  }

  async function get(query) {
    const url = new URL(config.orderEndpoint);
    url.search = new URLSearchParams(query);
    const response = await fetch(url, {
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw new Error('Lookup failed');
    return response.json();
  }

  // Apps Script accepts a JSON string without a CORS preflight. Never retry writes implicitly.
  async function post(data) {
    const response = await fetch(config.orderEndpoint, {
      method: 'POST',
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(45000),
      referrerPolicy: 'no-referrer'
    });
    if (!response.ok) throw new Error('Submission failed');
    const result = await response.json();
    if (!result?.ok) throw new Error('Submission was not confirmed');
    return result;
  }

  globalThis.FormisStudio = Object.freeze({ config: Object.freeze(config), get, post, maskClient, loadSheet });
})();
