import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const MAX_BODY = 16_384;
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/privacy.html', ['privacy.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/script.js', ['script.js', 'text/javascript; charset=utf-8']],
  ['/lesson.svg', ['lesson.svg', 'image/svg+xml']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']],
]);

function json(response, status, ok = false) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify({ ok }));
}

function applicationText(body) {
  const fields = new URLSearchParams(body);
  const value = (name) => (fields.get(name) ?? '').trim();
  const parent = value('parent');
  const contact = value('contact');
  const grade = value('grade');
  const subject = value('subject');
  const goal = value('goal');
  const comment = value('comment');
  const phone = /^\+?[\d\s().-]+$/.test(contact) && /^\d{10,15}$/.test(contact.replace(/\D/g, ''));
  const telegram = /^(?:@|(?:https?:\/\/)?t\.me\/)[a-z0-9_]{5,32}\/?$/i.test(contact);
  if (!parent || parent.length > 80 || contact.length > 80 || !(phone || telegram)
      || !/^(?:[1-9]|10|11)$/.test(grade)
      || !['Математика', 'Химия', 'Биология'].includes(subject)
      || !['ОГЭ', 'ЕГЭ', 'Школьная программа', 'Олимпиады', 'Другое'].includes(goal)
      || comment.length > 1200 || value('consent') !== 'yes') return null;

  return [
    'Новая заявка · Рядом', '',
    `Имя родителя: ${parent.replace(/\s+/g, ' ')}`, `Контакт: ${contact.replace(/\s+/g, ' ')}`,
    `Класс: ${grade}`, `Предмет: ${subject}`, `Цель: ${goal}`,
    ...(comment ? ['', 'Комментарий:', comment] : []), '', 'Согласие на обработку данных: получено',
  ].join('\n');
}

export function createApp({ token = '', chatId = '', fetchTelegram = globalThis.fetch } = {}) {
  let bucket = { expires: 0, count: 0 };
  const clients = new Map();

  function allowRequest(address) {
    const now = Date.now();
    if (now >= bucket.expires) {
      bucket = { expires: now + 60_000, count: 0 };
      clients.clear();
    }
    const count = clients.get(address) ?? 0;
    if (count >= 10 || bucket.count >= 40) return false;
    clients.set(address, count + 1);
    bucket.count++;
    return true;
  }

  return createServer({ requestTimeout: 20_000 }, async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const path = (request.url ?? '').split('?')[0];
    try {
      if (path === '/api/applications') {
        if (request.method !== 'POST') {
          response.setHeader('Allow', 'POST');
          return json(response, 405);
        }
        if (request.headers['sec-fetch-site'] === 'cross-site') return json(response, 403);
        if (request.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') return json(response, 415);
        if (!/^\d+:[\w-]+$/.test(token) || !/^-?\d+$/.test(chatId)) return json(response, 503);
        if (!allowRequest(request.socket.remoteAddress)) return json(response, 429);
        if (Number(request.headers['content-length']) > MAX_BODY) return json(response, 413);

        const chunks = [];
        let size = 0;
        for await (const chunk of request.iterator({ destroyOnReturn: false })) {
          size += chunk.length;
          if (size > MAX_BODY) {
            response.setHeader('Connection', 'close');
            return json(response, 413);
          }
          chunks.push(chunk);
        }
        const text = applicationText(Buffer.concat(chunks).toString('utf8'));
        if (!text) return json(response, 400);

        try {
          const upstream = await fetchTelegram(`https://api.telegram.org/bot${token}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId, text, link_preview_options: { is_disabled: true } }),
            signal: AbortSignal.timeout(8000),
            redirect: 'error',
          });
          if (!upstream.ok || (await upstream.json())?.ok !== true) return json(response, 502);
        } catch {
          return json(response, 502);
        }
        return json(response, 200, true);
      }

      const asset = assets.get(path);
      if (!asset) return json(response, 404);
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.setHeader('Allow', 'GET, HEAD');
        return json(response, 405);
      }
      const [file, contentType] = asset;
      const content = await readFile(new URL(file, import.meta.url));
      response.writeHead(200, { 'Content-Type': contentType, 'Content-Length': content.length });
      response.end(request.method === 'HEAD' ? undefined : content);
    } catch {
      if (!response.headersSent && !response.destroyed) json(response, 500);
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 8000);
  createApp({ token: process.env.TELEGRAM_BOT_TOKEN, chatId: process.env.TELEGRAM_CHAT_ID })
    .listen(port, process.env.HOST || '127.0.0.1', () => console.log(`Рядом: сервер запущен на порту ${port}`));
}