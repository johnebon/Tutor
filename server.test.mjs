import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from './server.mjs';

const valid = { parent: 'Анна', contact: '@test_contact', grade: '9', subject: 'Биология', goal: 'ОГЭ', consent: 'yes' };

async function start(t, options) {
  const server = createApp(options).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, send: (fields) => fetch(`${origin}/api/applications`, { method: 'POST', body: new URLSearchParams(fields) }) };
}

test('assets are served but secrets and server code are not', async (t) => {
  const { origin, send } = await start(t);
  assert.equal((await fetch(origin)).status, 200);
  assert.equal((await fetch(`${origin}/privacy.html`)).status, 200);
  assert.equal((await fetch(`${origin}/.env`)).status, 404);
  assert.equal((await fetch(`${origin}/server.mjs`)).status, 404);
  assert.equal((await send(valid)).status, 503);
});

test('validates before sending, and reports success only after Telegram confirms', async (t) => {
  let calls = 0;
  let payload;
  const { send } = await start(t, { token: '123:test-token', chatId: '-123', fetchTelegram: async (_, options) => {
    calls++;
    payload = JSON.parse(options.body);
    return Response.json({ ok: calls === 2 });
  } });
  assert.equal((await send({ ...valid, consent: '' })).status, 400);
  assert.equal((await send({ ...valid, subject: 'Физика' })).status, 400);
  assert.equal((await send({ ...valid, comment: 'я'.repeat(3000) })).status, 413);
  assert.equal(calls, 0);
  assert.equal((await send(valid)).status, 502);
  const response = await send(valid);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(payload.chat_id, '-123');
  assert.match(payload.text, /Предмет: Биология/);
  assert.match(payload.text, /Согласие на обработку данных: получено/);
  assert.equal(payload.parse_mode, undefined);
});