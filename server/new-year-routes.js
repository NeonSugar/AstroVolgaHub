import { createHash, timingSafeEqual } from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { normalizePlate, PLATE_ERROR } from '../new-year/plate-format.js';
import { getPromotionStatus, loadNewYearPromotion, normalizeSecretWord } from './new-year-config.js';
import { normalizePhone, validateCustomerName } from './validation.js';

const channels = ['telegram', 'max'];
const statusNames = { pending: 'На проверке', admitted: 'Допущен', rejected: 'Отклонён' };
const digest = (value) => createHash('sha256').update(value).digest();
const recoveryHash = (code) => typeof code === 'string' && /^[a-f\d]{48}$/i.test(code.trim())
  ? digest(code.trim().toLowerCase()).toString('hex')
  : null;

const matchedChannels = (words, campaign) => channels.filter((channel) => {
  const input = normalizeSecretWord(words?.[channel]);
  return input && campaign.words[channel] && timingSafeEqual(digest(input), digest(campaign.words[channel]));
});

const throttle = (limit) => rateLimit({
  windowMs: 10 * 60 * 1000,
  limit,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Слишком много попыток. Подождите несколько минут и попробуйте снова.' }
});

const getTickets = async (client, id) => {
  const result = await client.query(
    'SELECT number, channel, status FROM new_year_tickets WHERE participant_id = $1 ORDER BY number',
    [id]
  );
  return result.rows.map((row) => ({ number: String(row.number).padStart(6, '0'), channel: row.channel, status: row.status }));
};

const issueTickets = async (client, participantId, acceptedChannels) => {
  const { rowCount } = await client.query(
    `INSERT INTO new_year_tickets (participant_id, channel)
     SELECT $1, channel FROM unnest($2::text[]) AS channel
     ON CONFLICT (participant_id, channel) DO NOTHING`,
    [participantId, acceptedChannels]
  );
  const tickets = await getTickets(client, participantId);
  return { tickets, issued: rowCount };
};

const transaction = async (pool, work) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

export const createNewYearRouter = ({ pool, campaign = loadNewYearPromotion(), requireCsrf, getCsrfToken }) => {
  const router = express.Router();
  const limitedAttempts = throttle(12);
  const requireOpen = (_request, response, next) => getPromotionStatus(campaign) === 'open'
    ? next()
    : response.status(409).json({ error: 'Регистрация сейчас закрыта.' });
  const noWords = { error: 'Введите хотя бы одно правильное секретное слово.' };
  const badCode = { error: 'Не удалось найти билеты. Проверьте код восстановления.' };

  router.get('/settings', (_request, response) => {
    response.json({ ...campaign.publicConfig, state: getPromotionStatus(campaign), serverTime: new Date().toISOString() });
  });
  router.get('/session', throttle(45), (request, response) => response.json({ token: getCsrfToken(request) }));

  router.post('/words', throttle(36), requireCsrf, requireOpen, (request, response) => {
    const accepted = matchedChannels(request.body?.words, campaign);
    return accepted.length ? response.json({ channels: accepted }) : response.status(422).json(noWords);
  });

  router.post('/register', limitedAttempts, requireCsrf, requireOpen, async (request, response) => {
    const { name: rawName, phone: rawPhone, plate: rawPlate, code, words, rules, consent, rulesVersion, consentVersion, eligible } = request.body || {};
    const name = typeof rawName === 'string' && !/[\r\n]/.test(rawName) ? validateCustomerName(rawName) : null;
    const phone = typeof rawPhone === 'string' && /^[\d+()\s-]{10,24}$/.test(rawPhone) ? normalizePhone(rawPhone) : '';
    const plate = normalizePlate(rawPlate);
    const hash = recoveryHash(code);
    if (!plate) return response.status(422).json({ error: PLATE_ERROR });
    if (!name || !/^7\d{10}$/.test(phone) || !hash || eligible !== true || rules !== true || consent !== true) {
      return response.status(422).json({ error: 'Проверьте имя, телефон и оба согласия.' });
    }
    if (rulesVersion !== campaign.publicConfig.rulesVersion || consentVersion !== campaign.publicConfig.consentVersion) {
      return response.status(409).json({ error: 'Документы акции обновились. Обновите страницу и ознакомьтесь с новой версией.' });
    }
    const accepted = matchedChannels(words, campaign);
    if (!accepted.length) return response.status(422).json(noWords);

    const result = await transaction(pool, async (client) => {
      const { rows } = await client.query(
        `INSERT INTO new_year_participants (name, phone, plate, recovery_hash, rules_version, consent_version)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING RETURNING id`,
        [name, phone, plate, hash, rulesVersion, consentVersion]
      );
      const created = rows.length > 0;
      const participant = rows[0] || (await client.query(
        'SELECT id FROM new_year_participants WHERE plate = $1 AND recovery_hash = $2 FOR UPDATE',
        [plate, hash]
      )).rows[0];
      if (!participant) return null;
      return { ...(await issueTickets(client, participant.id, accepted)), created };
    });
    if (!result) return response.status(409).json({ error: 'Не удалось зарегистрировать заявку. Если автомобиль уже участвует, откройте «Мои билеты» с кодом восстановления.' });
    return response.status(result.created ? 201 : 200).json(result);
  });

  router.post('/lookup', limitedAttempts, requireCsrf, async (request, response) => {
    const hash = recoveryHash(request.body?.code);
    if (!hash) return response.status(404).json(badCode);
    const { rows } = await pool.query('SELECT id FROM new_year_participants WHERE recovery_hash = $1', [hash]);
    if (!rows.length) return response.status(404).json(badCode);
    return response.json({ tickets: await getTickets(pool, rows[0].id) });
  });

  router.post('/add-ticket', limitedAttempts, requireCsrf, requireOpen, async (request, response) => {
    const hash = recoveryHash(request.body?.code);
    if (!hash) return response.status(404).json(badCode);
    const accepted = matchedChannels(request.body?.words, campaign);
    if (!accepted.length) return response.status(422).json(noWords);

    const result = await transaction(pool, async (client) => {
      const { rows } = await client.query('SELECT id FROM new_year_participants WHERE recovery_hash = $1 FOR UPDATE', [hash]);
      return rows.length ? issueTickets(client, rows[0].id, accepted) : null;
    });
    return result ? response.json(result) : response.status(404).json(badCode);
  });

  return router;
};

const csvCell = (value) => {
  const text = value instanceof Date ? value.toISOString() : String(value ?? '');
  const safe = /^\s*[=+@-]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
};

export const exportNewYearTickets = (pool) => async (_request, response) => {
  const { rows } = await pool.query(`SELECT t.number, p.name, p.phone, p.plate, t.channel, t.status,
    t.created_at, p.created_at AS consent_at, p.rules_version, p.consent_version
    FROM new_year_tickets t JOIN new_year_participants p ON p.id = t.participant_id ORDER BY t.number`);
  const header = ['Билет', 'Имя', 'Телефон', 'Госномер', 'Канал', 'Статус', 'Выдан (UTC)', 'Согласия приняты (UTC)', 'Версия правил', 'Версия согласия'];
  const data = rows.map((row) => [String(row.number).padStart(6, '0'), row.name, `+${row.phone}`, row.plate,
    row.channel === 'max' ? 'MAX' : 'Telegram', statusNames[row.status], row.created_at, row.consent_at,
    row.rules_version, row.consent_version]);
  const csv = [header, ...data].map((row) => row.map(csvCell).join(';')).join('\r\n');
  response.attachment('new-year-tickets.csv').type('text/csv; charset=utf-8').send(`\uFEFF${csv}\r\n`);
};
