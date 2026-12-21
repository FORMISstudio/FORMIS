// Localize the locked tile and the landing page for previously shared template links.
(() => {
  const lang = new URLSearchParams(location.search).get('lang') || navigator.language;
  if (/^ru(?:-|$)/i.test(lang)) return;
  document.querySelectorAll('[data-en]').forEach(node => {
    node.textContent = node.dataset.en;
    node.lang = 'en';
  });
  if (document.querySelector('.availability')) document.documentElement.lang = 'en';
})();
