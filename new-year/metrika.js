export function setupAnalytics(id) {
  if (!id || location.protocol !== 'https:') return;

  window.ym ||= function queueMetrika() { (window.ym.a ||= []).push(arguments); };
  window.ym.l ||= Date.now();
  const tag = document.createElement('script');
  tag.async = true;
  tag.src = `https://mc.yandex.ru/metrika/tag.js?id=${id}`;
  document.head.append(tag);
  window.ym(id, 'init', {
    webvisor: false,
    clickmap: false,
    trackLinks: false,
    disableYtm: true,
    url: `${location.origin}${location.pathname}`
  });
}
