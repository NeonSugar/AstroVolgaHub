import { setupAnalytics } from './metrika.js';

async function initialize() {
  let settings;
  try {
    const response = await fetch('../api/promotion/new-year/settings', { cache: 'no-store' });
    if (!response.ok) return;
    settings = await response.json();
  } catch {
    // The results and their links also work from the static HTML.
    return;
  }

  setupAnalytics(settings.metrikaId);
  for (const link of document.querySelectorAll('[data-channel]')) {
    const channel = link.dataset.channel;
    if (settings.channels[channel]) link.href = settings.channels[channel];
    link.addEventListener('click', () => {
      if (settings.metrikaId && typeof window.ym === 'function') {
        window.ym(settings.metrikaId, 'reachGoal', `new_year_${channel}_click`);
      }
    });
  }
}

if (location.protocol !== 'file:') initialize();
