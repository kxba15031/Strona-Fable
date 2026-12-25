/* Praca bez internetu i instalacja na ekranie głównym: rejestruje sw.js (tylko na stronie www). */

/** Przy pierwszej wizycie pliki pobrały się, zanim sw.js zaczął działać – pobiera je jeszcze raz przez niego. */
function warmCache() {
  const files = performance.getEntriesByType('resource').map((entry) => entry.name)
    .filter((url) => new URL(url).origin === window.location.origin);
  [window.location.href.split('#')[0], ...files].forEach((url) => { fetch(url).catch(() => {}); });
}

export function initOffline() {
  if (!('serviceWorker' in navigator) || window.claude || !/^https?:$/.test(window.location.protocol)) return;
  if (!navigator.serviceWorker.controller) {
    navigator.serviceWorker.addEventListener('controllerchange', warmCache, { once: true });
  }
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* bez trybu offline */ });
  });
}
