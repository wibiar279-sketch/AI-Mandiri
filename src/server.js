import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import express from 'express';
import { createAuth } from './auth.js';
import { UserError, buildRequest, explainError, streamAnswer, validateMessages } from './claude.js';
import { loadConfig } from './config.js';
import { DocStore } from './docs.js';

const local = (path) => fileURLToPath(new URL(path, import.meta.url));

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

function createDailyLimit(max) {
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  let day = today();
  let used = 0;
  return () => {
    if (day !== today()) {
      day = today();
      used = 0;
    }
    if (used >= max) throw new UserError('Batas pertanyaan hari ini sudah habis. Coba lagi besok.', 429);
    used += 1;
  };
}

export function createApp(config, { client, store }) {
  const app = express();
  const auth = createAuth(config.password);
  const countQuestion = createDailyLimit(config.dailyLimit);

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // hosting menaruh satu proxy di depan aplikasi
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': CSP,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex',
    });
    next();
  });

  app.get('/healthz', (req, res) => res.json({ ok: true }));
  app.get('/vendor/marked.js', (req, res) => res.sendFile(local('../node_modules/marked/lib/marked.esm.js')));
  app.get('/vendor/purify.js', (req, res) => {
    res.type('text/javascript').sendFile(local('../node_modules/dompurify/dist/purify.es.mjs'));
  });
  app.use(express.static(local('../public')));

  app.use('/api', express.json({ limit: '2mb' }), (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.post('/api/login', auth.login);
  app.post('/api/logout', auth.logout);
  app.use('/api', auth.require);

  app.get('/api/status', async (req, res) => {
    await store.load().catch(() => {}); // penyebabnya ikut di status().error
    res.json(store.status());
  });

  app.get('/api/docs/:sha', async (req, res) => {
    await store.load();
    const doc = store.find(req.params.sha);
    if (!doc) throw new UserError('Dokumen ini sudah tidak ada atau sudah diperbarui.', 404);
    // CSP halaman memblokir penampil PDF bawaan browser, jadi file memakai aturan sendiri.
    res.set('Content-Security-Policy', "frame-ancestors 'none'");
    res.type(doc.kind === 'pdf' ? 'application/pdf' : 'text/plain; charset=utf-8');
    res.set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(doc.name.split('/').pop())}`);
    res.send(doc.bytes);
  });

  app.post('/api/chat', async (req, res) => {
    const messages = req.body?.messages;
    validateMessages(messages);
    const { docs, unread } = await store.load().catch((error) => {
      throw new UserError(`Dokumen belum bisa dimuat, jadi pertanyaan tidak dijawab. ${error.message}`, 503);
    });
    countQuestion();

    const abort = new AbortController();
    res.on('close', () => abort.abort());
    res.type('application/x-ndjson').set('X-Accel-Buffering', 'no');
    res.flushHeaders();
    const send = (event) => res.write(`${JSON.stringify(event)}\n`);

    try {
      const request = buildRequest({ docs, unread, messages, model: config.model, effort: config.effort });
      const { citations, stopReason, usage } = await streamAnswer({
        client,
        request,
        docs,
        signal: abort.signal,
        send,
      });
      console.log('jawaban', {
        citations,
        stopReason,
        input: usage.input_tokens,
        cacheRead: usage.cache_read_input_tokens,
        cacheWrite: usage.cache_creation_input_tokens,
        output: usage.output_tokens,
      });
    } catch (error) {
      if (abort.signal.aborted) return;
      console.error('Gagal menjawab:', error.status ?? '', error.message);
      send({ type: 'error', message: explainError(error) });
    }
    res.end();
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Alamat tidak ditemukan.' }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status ?? 500;
    if (status >= 500) console.error('Kesalahan server:', error.message);
    res.status(status).json({ error: explainError(error) });
  });
  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const config = loadConfig();
    const store = new DocStore(config.docs);
    const client = new Anthropic({ apiKey: config.apiKey });
    store.load().catch(() => {}); // muat lebih awal; kegagalan sudah dicatat dan tampil di aplikasi
    createApp(config, { client, store }).listen(config.port, () => {
      console.log(`ALI Chat berjalan di port ${config.port}`);
    });
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
