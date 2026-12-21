// Both headers use one disclosure button. Int replaces its sidebar on route changes.
(() => {
  'use strict';

  const button = document.querySelector('.menu-toggle');
  const panel = () => document.getElementById(button.getAttribute('aria-controls'));
  const isOpen = () => button.getAttribute('aria-expanded') === 'true';
  const compact = matchMedia(button.dataset.breakpoint);

  function toggle(open) {
    button.setAttribute('aria-expanded', String(open));
    panel()?.classList.toggle('is-open', open);
  }

  function syncLayout() {
    toggle(false);
    // Keep Tab order consistent with the visible header on both layouts.
    const nav = panel();
    const tools = button.closest('.tools');
    if (tools && nav) {
      if (compact.matches) tools.after(nav);
      else tools.before(nav);
    }
  }

  button.addEventListener('click', () => toggle(!isOpen()));
  document.addEventListener('click', (event) => {
    if (isOpen() && !button.contains(event.target)) toggle(false);
  });
  document.addEventListener('focusin', (event) => {
    if (isOpen() && event.target !== button && !panel()?.contains(event.target)) toggle(false);
  });
  document.addEventListener('keydown', (event) => {
    if (!isOpen()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      toggle(false);
      button.focus({ preventScroll: true });
    }
  });
  addEventListener('hashchange', () => toggle(false));
  compact.addEventListener('change', syncLayout);
  syncLayout();
})();
