import { formatPlateInput, normalizePlate, PLATE_ERROR } from './plate-format.js';

(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const all = (selector, root = document) => [...root.querySelectorAll(selector)];
  const quiz = $('[data-quiz]');
  const registration = $('#registration');
  const steps = all('[data-step]', quiz);
  const progress = $('[data-progress]', quiz);
  const wordForm = $('[data-words]');
  const registerForm = $('[data-registration]');
  const plateInput = $('#participant-plate');
  const plateError = $('#plate-error');
  const lookupForm = $('[data-lookup-form]');
  const addForm = $('[data-add-form]');
  const notice = $('[data-campaign-status]');
  const status = $('[data-form-status]');
  const sticky = $('[data-sticky]');
  const dialog = $('[data-ineligible]');
  const channelNames = { telegram: 'Telegram', max: 'MAX' };
  const ticketStatuses = { pending: 'На проверке', admitted: 'Допущен', rejected: 'Отклонён' };
  const codeKey = 'astro-new-year-2026-code';
  const pendingCodeKey = 'astro-new-year-2026-pending-code';
  const stepKey = 'astro-new-year-2026-step';
  let settings;
  let currentStep = '1';
  let state = 'loading';
  let code = loadSession(codeKey) || '';
  let pendingCode = loadSession(pendingCodeKey) || '';
  let accepted = [];
  let tickets = [];
  let busy = false;

  function loadSession(key) {
    try { return sessionStorage.getItem(key); } catch { return null; }
  }

  function saveSession(key, value) {
    try { sessionStorage.setItem(key, value); } catch { /* The current tab still keeps the state. */ }
  }

  function feedback(message = '', error = false) {
    status.hidden = !message;
    status.textContent = message;
    status.dataset.error = String(error);
  }

  function showStep(step, focus = true) {
    currentStep = String(step);
    const active = steps.find((panel) => panel.dataset.step === currentStep);
    steps.forEach((panel) => { panel.hidden = panel !== active; });
    progress.hidden = !/^[1-4]$/.test(currentStep);
    if (!progress.hidden) {
      $('[data-step-label]').textContent = `Шаг ${currentStep} из 4`;
      all('li', progress).forEach((item, index) => {
        item.classList.toggle('is-done', index + 1 < Number(currentStep));
        if (index + 1 === Number(currentStep)) item.setAttribute('aria-current', 'step');
        else item.removeAttribute('aria-current');
      });
    }
    // On a fresh load step 4 returns to the words. Contact fields stay in memory only.
    if (!['lookup', 'result'].includes(currentStep)) saveSession(stepKey, currentStep);
    feedback();
    if (focus) {
      const heading = $('h3', active);
      heading.focus({ preventScroll: true });
      if (heading.getBoundingClientRect().top < 12 || heading.getBoundingClientRect().top > innerHeight - 110) {
        heading.scrollIntoView({ block: 'center' });
      }
    }
    updateSticky();
  }

  function updateSticky() {
    const heroAction = $('.promotion-hero [data-join]').getBoundingClientRect();
    const quizBox = registration.getBoundingClientRect();
    const footer = $('.site-footer').getBoundingClientRect();
    const quizVisible = quizBox.top < innerHeight - 60 && quizBox.bottom > 70;
    sticky.hidden = state !== 'open' || heroAction.bottom > 10 || quizVisible || footer.top < innerHeight - 65;
  }

  function updateState(next) {
    state = next;
    const messages = {
      draft: 'Регистрация пока закрыта.',
      upcoming: 'Регистрация ещё не началась.',
      closed: 'Регистрация завершена.',
      unavailable: 'Не удалось загрузить сроки. Обновите страницу, чтобы повторить.'
    };
    notice.hidden = state === 'open';
    notice.textContent = messages[state] || '';
    $('[data-yes]').disabled = state !== 'open';
    if (state !== 'open') {
      addForm.hidden = true;
      if (/^[2-4]$/.test(currentStep)) showStep('1', false);
    }
    updateSticky();
  }

  function renderPrizes(prizes) {
    if (!prizes.length) return;
    const list = $('[data-prizes]');
    const sorted = [...prizes].sort((a, b) => Number(b.main) - Number(a.main));
    list.classList.toggle('is-four-up', sorted.length === 4);
    for (const prize of sorted) {
      const card = document.createElement('article');
      card.className = prize.main ? 'promotion-prize is-main' : 'promotion-prize';
      const image = document.createElement('img');
      image.src = prize.image;
      image.alt = '';
      image.loading = 'lazy';
      const copy = document.createElement('div');
      const meta = document.createElement('div');
      meta.className = 'promotion-prize-meta';
      if (prize.main) {
        const tag = document.createElement('span');
        tag.className = 'promotion-prize-tag';
        tag.textContent = 'Главный приз';
        meta.append(tag);
      }
      if (prize.quantity) {
        const quantity = document.createElement('span');
        quantity.className = 'promotion-prize-quantity';
        quantity.textContent = `${prize.quantity} шт.`;
        meta.append(quantity);
      }
      if (meta.childElementCount) copy.append(meta);
      const title = document.createElement('h3');
      title.textContent = prize.name;
      copy.append(title);
      if (prize.description) {
        const description = document.createElement('p');
        description.textContent = prize.description;
        copy.append(description);
      }
      card.append(image, copy);
      list.append(card);
    }
    list.hidden = false;
    $('[data-prize-empty]').hidden = true;
  }

  function updateCountdown() {
    if (state !== 'upcoming' && state !== 'open') return;
    const countdown = $('[data-countdown]');
    const starts = Date.parse(settings.startsAt);
    const ends = Date.parse(settings.endsAt);
    const now = Date.now() + settings.clockOffset;
    if (now >= ends) {
      updateState('closed');
      countdown.hidden = true;
      return;
    }
    if (state === 'upcoming' && now >= starts) updateState('open');
    if (state !== 'open') return;
    const minutes = Math.ceil((ends - now) / 60000);
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor(minutes % 1440 / 60);
    countdown.textContent = `До конца регистрации: ${days ? `${days} дн. ` : ''}${hours} ч ${minutes % 60} мин`;
    countdown.hidden = false;
  }

  function setupAnalytics(id) {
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

  function reachGoal(name, params) {
    if (settings?.metrikaId && typeof window.ym === 'function') window.ym(settings.metrikaId, 'reachGoal', name, params);
  }

  async function getJson(route, options) {
    const response = await fetch(`../api/promotion/new-year/${route}`, { cache: 'no-store', ...options });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Сервис временно недоступен. Попробуйте ещё раз.');
    return data;
  }

  async function send(route, data) {
    // Fetch per action so a long quiz or a regenerated session does not leave an old token in the page.
    const csrf = (await getJson('session')).token;
    return getJson(route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify(data)
    });
  }

  async function runAction(form, action) {
    if (busy) return;
    busy = true;
    feedback();
    const buttons = all('button:not(:disabled):not([hidden])', form);
    buttons.forEach((button) => { button.disabled = true; });
    form.setAttribute('aria-busy', 'true');
    try { await action(); } catch (error) {
      feedback(error instanceof TypeError ? 'Проверьте интернет-соединение и повторите попытку.' : error.message, true);
    } finally {
      buttons.forEach((button) => { button.disabled = false; });
      form.removeAttribute('aria-busy');
      busy = false;
    }
  }

  function wordValues() {
    return Object.fromEntries(new FormData(wordForm));
  }

  function resetWordHint() {
    accepted = [];
    $('[data-word-hint]').hidden = true;
    $('[data-accept-one]').hidden = true;
  }

  function showContact() {
    $('[data-ticket-intent]').textContent = accepted.length === 2
      ? 'После регистрации вы получите два билета.'
      : `После регистрации вы получите один билет за ${channelNames[accepted[0]]}.`;
    showStep('4');
  }

  function renderTickets(result, newRegistration = false) {
    tickets = result.tickets;
    const list = $('[data-tickets]');
    const cards = tickets.map((ticket) => {
      const card = document.createElement('div');
      card.className = 'promotion-ticket';
      const channel = document.createElement('span');
      channel.textContent = `Билет · ${channelNames[ticket.channel]}`;
      const number = document.createElement('strong');
      number.textContent = `№ ${ticket.number}`;
      const ticketState = document.createElement('span');
      ticketState.textContent = ticketStatuses[ticket.status];
      card.append(channel, number, ticketState);
      return card;
    });
    list.replaceChildren(...cards);
    $('[data-result-title]').textContent = newRegistration ? 'Ваша заявка зарегистрирована' : 'Ваши билеты';
    $('[data-recovery-code]').textContent = code;
    const missing = Object.keys(channelNames).find((channel) => !tickets.some((ticket) => ticket.channel === channel));
    addForm.hidden = !missing || state !== 'open';
    if (missing && state === 'open') {
      addForm.dataset.channel = missing;
      $('[data-second-label]').textContent = `Секретное слово из ${channelNames[missing]}`;
      const link = $('[data-second-link]');
      link.dataset.channel = missing;
      link.href = settings.channels[missing];
      link.textContent = `Открыть ${channelNames[missing]}`;
    }
    addForm.reset();
    showStep('result');
  }

  $('[data-yes]').addEventListener('click', () => showStep('2'));
  $('[data-no]').addEventListener('click', () => dialog.showModal());
  $('[data-next-words]').addEventListener('click', () => showStep('3'));
  $('[data-accept-one]').addEventListener('click', showContact);
  all('[data-back]').forEach((button) => button.addEventListener('click', () => showStep(button.dataset.back)));
  all('[data-lookup]').forEach((control) => control.addEventListener('click', (event) => {
    event.preventDefault();
    if (busy) return;
    $('#recovery-code').value = code || pendingCode;
    showStep('lookup');
  }));
  all('[data-join]').forEach((control) => control.addEventListener('click', () => {
    if (currentStep === 'lookup' && !busy) showStep('1', false);
  }));
  document.addEventListener('click', (event) => {
    const channel = event.target.closest('a[data-channel]')?.dataset.channel;
    if (channel) reachGoal(`new_year_${channel}_click`);
  });

  wordForm.addEventListener('input', () => { resetWordHint(); feedback(); });
  wordForm.addEventListener('submit', (event) => {
    event.preventDefault();
    runAction(wordForm, async () => {
      resetWordHint();
      accepted = (await send('words', { words: wordValues() })).channels;
      if (accepted.length === 2) return showContact();
      const missing = accepted[0] === 'telegram' ? 'MAX' : 'Telegram';
      const hint = $('[data-word-hint]');
      hint.textContent = `После регистрации вы получите один билет. Чтобы получить второй, введите слово из ${missing}.`;
      hint.hidden = false;
      $('[data-accept-one]').hidden = false;
      $('[data-accept-one]').focus();
    });
  });

  function validatePlateField(showError = false) {
    const valid = Boolean(normalizePlate(plateInput.value));
    const message = valid ? '' : plateInput.value.trim() ? PLATE_ERROR : 'Укажите госномер автомобиля.';
    plateInput.setCustomValidity(message);
    const visibleError = !valid && showError;
    if (visibleError) plateInput.setAttribute('aria-invalid', 'true');
    else plateInput.removeAttribute('aria-invalid');
    plateError.textContent = visibleError ? message : '';
    plateError.hidden = !visibleError;
  }

  plateInput.addEventListener('input', (event) => {
    if (event.isComposing) return;
    const { value, selectionStart } = plateInput;
    const formatted = formatPlateInput(value);
    if (formatted !== value) {
      const caret = selectionStart === value.length ? formatted.length : formatPlateInput(value.slice(0, selectionStart)).length;
      plateInput.value = formatted;
      plateInput.setSelectionRange(caret, caret);
    }
    validatePlateField(!plateError.hidden);
  });
  plateInput.addEventListener('blur', () => validatePlateField(Boolean(plateInput.value.trim()) || !plateError.hidden));
  plateInput.addEventListener('invalid', () => validatePlateField(true));

  registerForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const plate = normalizePlate(plateInput.value);
    if (!plate) {
      validatePlateField(true);
      plateInput.focus();
      return;
    }
    runAction(registerForm, async () => {
      if (!pendingCode) {
        if (!globalThis.crypto?.getRandomValues) throw new Error('Для регистрации откройте страницу в современном браузере.');
        pendingCode = [...crypto.getRandomValues(new Uint8Array(24))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
        saveSession(pendingCodeKey, pendingCode);
      }
      const fields = new FormData(registerForm);
      const result = await send('register', {
        name: fields.get('name'), phone: fields.get('phone'), plate, code: pendingCode,
        words: wordValues(), eligible: true, rules: fields.has('rules'), consent: fields.has('consent'),
        rulesVersion: settings.rulesVersion, consentVersion: settings.consentVersion
      });
      if (result.created) reachGoal('new_year_registration_complete', { tickets: result.tickets.length });
      code = pendingCode;
      saveSession(codeKey, code);
      pendingCode = '';
      saveSession(pendingCodeKey, '');
      registerForm.reset();
      validatePlateField();
      wordForm.reset();
      resetWordHint();
      saveSession(stepKey, '1');
      renderTickets(result, true);
    });
  });

  lookupForm.addEventListener('submit', (event) => {
    event.preventDefault();
    runAction(lookupForm, async () => {
      const enteredCode = new FormData(lookupForm).get('code').trim().toLowerCase();
      const result = await send('lookup', { code: enteredCode });
      code = enteredCode;
      saveSession(codeKey, code);
      lookupForm.reset();
      renderTickets(result);
    });
  });

  addForm.addEventListener('submit', (event) => {
    event.preventDefault();
    runAction(addForm, async () => {
      const channel = addForm.dataset.channel;
      const result = await send('add-ticket', { code, words: { [channel]: new FormData(addForm).get('word') } });
      renderTickets(result);
      feedback(result.issued ? 'Второй билет добавлен.' : 'Билет за этот канал уже выдан.');
    });
  });

  $('[data-copy]').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(`${tickets.map((ticket) => `${channelNames[ticket.channel]}: № ${ticket.number}`).join('\n')}\nКод восстановления: ${code}`);
      feedback('Номера билетов и код скопированы.');
    } catch { feedback('Выделите номера и код на экране, чтобы скопировать их вручную.'); }
  });

  window.addEventListener('scroll', updateSticky, { passive: true });
  window.addEventListener('resize', updateSticky);

  async function initialize() {
    const savedStep = loadSession(stepKey);
    try {
      settings = await getJson('settings');
    } catch {
      updateState('unavailable');
      return;
    }
    settings.clockOffset = Date.parse(settings.serverTime) - Date.now();
    const dateOptions = { year: 'numeric', month: 'long', day: 'numeric', timeZone: settings.timeZone };
    const dateFormat = new Intl.DateTimeFormat('ru-RU', dateOptions);
    const dateTimeFormat = new Intl.DateTimeFormat('ru-RU', {
      ...dateOptions, hour: '2-digit', minute: '2-digit', timeZoneName: 'short'
    });
    const clockFormat = new Intl.DateTimeFormat('en-GB', {
      timeZone: settings.timeZone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
    all('[data-date]').forEach((node) => {
      const field = node.dataset.date;
      const instant = Date.parse(settings[field]);
      if (field === 'drawAt') node.closest('[data-draw-date]').hidden = !Number.isFinite(instant);
      if (!Number.isFinite(instant)) return;
      const isMidnight = clockFormat.format(instant) === '00:00:00';
      if (field === 'endsAt' && isMidnight) {
        // A midnight cutoff is exclusive. Show the previous day as the final day for entries.
        node.textContent = `${dateFormat.format(instant - 1)} включительно`;
      } else {
        const format = field === 'startsAt' && isMidnight ? dateFormat : dateTimeFormat;
        node.textContent = format.format(instant);
      }
    });
    if (settings.awardsPeriod) {
      $('[data-awards]').textContent = settings.awardsPeriod;
      $('[data-awards-date]').hidden = false;
    }
    all('[data-legal]').forEach((link) => {
      const url = settings[link.dataset.legal];
      if (url) {
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.hidden = false;
      }
    });
    all('a[data-channel]').forEach((link) => { link.href = settings.channels[link.dataset.channel] || link.href; });
    if (settings.osagoUrl) $('[data-osago]').href = settings.osagoUrl;
    renderPrizes(settings.prizes);
    updateState(settings.state);
    if (state === 'open' && ['2', '3', '4'].includes(savedStep)) showStep(savedStep === '4' ? '3' : savedStep, false);
    updateCountdown();
    if (state === 'open' || state === 'upcoming') setInterval(updateCountdown, 1000);
    setupAnalytics(settings.metrikaId);
  }

  initialize();
})();
