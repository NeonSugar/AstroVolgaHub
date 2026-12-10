import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import express from 'express';
import pg from 'pg';
import { formatPlateInput, normalizePlate, PLATE_ERROR } from '../new-year/plate-format.js';
import { createNewYearRouter } from '../server/new-year-routes.js';

const databaseUrl = process.env.PROMOTION_TEST_DATABASE_URL;

test('Russian car plates support two- and three-digit regions and normalize pasted text', () => {
  assert.equal(formatPlateInput('a123aa'), 'А123АА');
  assert.equal(formatPlateInput('a123aa1'), 'А123АА 1');
  assert.equal(formatPlateInput('a 123-aa 185'), 'А123АА 185');
  assert.equal(normalizePlate('a123aa77'), 'А123АА77');
  assert.equal(normalizePlate('а123аа 185'), 'А123АА185');

  for (const invalid of ['А123АА 1', 'А123АА 000', 'А123АА 077', 'А123АА 00', 'А123АА 7777', 'А123ЯА 77', '1234 AB-7', 'А123АА185 UA']) {
    assert.equal(normalizePlate(invalid), null, invalid);
    if (invalid.includes('Я') || invalid.endsWith('UA')) assert.equal(formatPlateInput(invalid), invalid);
  }
});

test('one car gets at most one ticket per channel, including simultaneous requests with different phones', {
  skip: !databaseUrl && 'Set PROMOTION_TEST_DATABASE_URL to run with a test PostgreSQL database'
}, async () => {
  const schema = `promotion_test_${randomBytes(8).toString('hex')}`;
  const admin = new pg.Client({ connectionString: databaseUrl });
  const pool = new pg.Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}` });
  let server;
  await admin.connect();
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    const [initial, uniquePlate] = await Promise.all(['006_new_year_promotion.sql', '007_new_year_unique_plate.sql']
      .map((file) => readFile(new URL(`../server/sql/${file}`, import.meta.url), 'utf8')));
    await pool.query(initial);
    const insertLegacy = `INSERT INTO new_year_participants (name, phone, plate, recovery_hash, rules_version, consent_version)
      VALUES ('Прежняя заявка', $1, 'А740ВВ180', $2, 'test', 'test')`;
    await pool.query(insertLegacy, ['79990000200', 'legacy-first']);
    const migrationClient = await pool.connect();
    try {
      await migrationClient.query('BEGIN');
      await migrationClient.query(insertLegacy, ['79990000201', 'legacy-second']);
      await assert.rejects(migrationClient.query(uniquePlate), /несколько регистраций на один госномер/);
    } finally {
      await migrationClient.query('ROLLBACK');
      migrationClient.release();
    }
    await pool.query(uniquePlate);
    await pool.query(uniquePlate);
    const legacy = await pool.query('SELECT phone FROM new_year_participants WHERE plate = $1', ['А740ВВ180']);
    assert.deepEqual(legacy.rows, [{ phone: '79990000200' }]);

    const app = express();
    app.use(express.json());
    app.use(createNewYearRouter({
      pool,
      requireCsrf: (_request, _response, next) => next(),
      campaign: {
        enabled: true,
        publicConfig: {
          startsAt: new Date(Date.now() - 3_600_000).toISOString(),
          endsAt: new Date(Date.now() + 3_600_000).toISOString(),
          rulesVersion: 'test',
          consentVersion: 'test'
        },
        words: { telegram: 'снег', max: 'подарок' }
      }
    }));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const post = async (path, data) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/${path}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
      });
      return { status: response.status, body: await response.json() };
    };

    const registration = {
      name: 'Тестовый участник', eligible: true, rules: true, consent: true,
      rulesVersion: 'test', consentVersion: 'test', words: { telegram: 'снег' }
    };
    const attempts = [
      { ...registration, phone: '+7 999 000-01-00', plate: 'A741BB180', code: 'a'.repeat(48) },
      { ...registration, phone: '+7 999 000-01-01', plate: 'а741 вв 180', code: 'b'.repeat(48) }
    ];
    const invalid = await post('register', { ...attempts[0], plate: '1234 AB-7' });
    assert.equal(invalid.status, 422);
    assert.equal(invalid.body.error, PLATE_ERROR);
    const results = await Promise.all(attempts.map((attempt) => post('register', attempt)));
    assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
    const acceptedIndex = results.findIndex(({ status }) => status === 201);
    const accepted = attempts[acceptedIndex];
    const declined = attempts[1 - acceptedIndex];
    const firstTickets = results[acceptedIndex].body.tickets;
    assert.equal(firstTickets.length, 1);
    assert.equal(results[1 - acceptedIndex].body.tickets, undefined);
    assert.equal((await post('lookup', { code: declined.code })).status, 404);

    const retry = await post('register', { ...accepted, phone: declined.phone });
    assert.equal(retry.status, 200);
    assert.equal(retry.body.issued, 0);
    assert.deepEqual(retry.body.tickets, firstTickets);

    const addition = { code: accepted.code, words: { max: 'подарок' } };
    const additions = await Promise.all([post('add-ticket', addition), post('add-ticket', addition)]);
    assert.deepEqual(additions.map(({ body }) => body.issued).sort(), [0, 1]);
    assert.deepEqual(additions[0].body.tickets.map(({ channel }) => channel), ['telegram', 'max']);
    assert.deepEqual(additions[0].body.tickets, additions[1].body.tickets);

    const differentCar = await post('register', { ...declined, phone: accepted.phone, plate: 'A742BB180' });
    assert.equal(differentCar.status, 201);
    assert.equal(differentCar.body.tickets.length, 1);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  }
});
