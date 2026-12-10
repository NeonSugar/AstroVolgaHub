import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const defaults = JSON.parse(readFileSync(fileURLToPath(new URL('./new-year.example.json', import.meta.url)), 'utf8'));

const safeUrl = (value) => {
  if (typeof value !== 'string' || /[\\\s]/.test(value)) return '';
  if (/^\/(?!\/)/.test(value)) return value;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
};

const date = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value)) ? value : '';
const text = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';

export const normalizeSecretWord = (value) => typeof value === 'string' && value.length <= 80
  ? value.normalize('NFKC').trim().toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/\s+/g, ' ')
  : '';

export const loadNewYearPromotion = (env = {}) => {
  const custom = env.NEW_YEAR_CONFIG ? JSON.parse(readFileSync(env.NEW_YEAR_CONFIG, 'utf8')) : {};
  const raw = { ...defaults, ...custom };
  const publicConfig = {
    startsAt: date(raw.startsAt),
    endsAt: date(raw.endsAt),
    drawAt: date(raw.drawAt),
    awardsPeriod: text(raw.awardsPeriod, 160),
    timeZone: raw.timeZone,
    rulesUrl: safeUrl(raw.rulesUrl),
    rulesVersion: text(raw.rulesVersion, 80),
    consentUrl: safeUrl(raw.consentUrl),
    consentVersion: text(raw.consentVersion, 80),
    privacyUrl: safeUrl(raw.privacyUrl),
    osagoUrl: safeUrl(raw.osagoUrl),
    channels: { telegram: safeUrl(raw.telegramUrl), max: safeUrl(raw.maxUrl) },
    metrikaId: Number.isSafeInteger(raw.metrikaId) && raw.metrikaId > 0 ? raw.metrikaId : null,
    prizes: Array.isArray(raw.prizes) ? raw.prizes.map((prize) => ({
      name: text(prize?.name, 120),
      quantity: Number.isSafeInteger(prize?.quantity) && prize.quantity > 0 ? prize.quantity : null,
      description: text(prize?.description, 300),
      image: prize?.image?.startsWith?.('/assets/') ? safeUrl(prize.image) : '',
      main: prize?.main === true
    })).filter((prize) => prize.name && prize.image) : []
  };
  try {
    new Intl.DateTimeFormat('ru', { timeZone: publicConfig.timeZone }).format();
  } catch {
    publicConfig.timeZone = defaults.timeZone;
  }
  const words = {
    telegram: normalizeSecretWord(env.NEW_YEAR_TELEGRAM_WORD),
    max: normalizeSecretWord(env.NEW_YEAR_MAX_WORD)
  };

  const { startsAt, endsAt, drawAt, prizes } = publicConfig;
  const complete = [startsAt, endsAt, publicConfig.rulesUrl,
    publicConfig.rulesVersion, publicConfig.consentUrl, publicConfig.consentVersion, publicConfig.privacyUrl,
    publicConfig.osagoUrl, ...Object.values(publicConfig.channels), ...Object.values(words)].every(Boolean);
  const drawDateValid = raw.drawAt == null || raw.drawAt === '' || Date.parse(drawAt) >= Date.parse(endsAt);
  const datesOrdered = Date.parse(startsAt) < Date.parse(endsAt) && drawDateValid;
  const enabled = raw.enabled === true;
  if (enabled && (!complete || !datesOrdered || !prizes.length || words.telegram === words.max)) {
    throw new Error('Для новогодней акции заполните обязательные настройки, призовой фонд и разные секретные слова. Проверьте порядок дат.');
  }
  return { enabled, publicConfig, words };
};

export const getPromotionStatus = (campaign, now = Date.now()) => {
  if (!campaign.enabled) return 'draft';
  if (now < Date.parse(campaign.publicConfig.startsAt)) return 'upcoming';
  return now < Date.parse(campaign.publicConfig.endsAt) ? 'open' : 'closed';
};
