import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import { DocStore } from '../src/docs.js';
import { createApp } from '../src/server.js';
import { fakeClaude, fakeGitHub, listen, pageCitation } from './fakes.js';

const PASSWORD = 'kata-sandi-uji-123';
const FILES = { 'b-aturan.pdf': '%PDF-1.7 isi fiktif', 'a-catatan': 'Catatan fiktif', 'c-tabel.xlsx': 'PK\0\0biner' };
let github, claude, app, cookie;

async function start(overrides = {}) {
  const store = new DocStore({ token: 'token-uji', repo: 'uji/dokumen', branch: 'main', path: 'DOC', apiUrl: github.url });
  const client = new Anthropic({ apiKey: 'kunci-uji', baseURL: claude.url, maxRetries: 0 });
  const config = { password: PASSWORD, dailyLimit: 100, model: 'model-uji', effort: 'medium', ...overrides };
  return listen(createApp(config, { client, store }));
}

const post = (url, body, headers = {}) =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

async function login(url) {
  const response = await post(`${url}/api/login`, { password: PASSWORD });
  return response.headers.get('set-cookie').split(';')[0];
}

async function ask(messages, url = app.url, session = cookie) {
  const response = await post(`${url}/api/chat`, { messages }, { cookie: session });
  const text = await response.text();
  const events = response.ok ? text.trim().split('\n').map((line) => JSON.parse(line)) : [];
  return { status: response.status, events, error: response.ok ? null : JSON.parse(text).error };
}
const user = (text) => ({ role: 'user', text });
const assistant = (text) => ({ role: 'assistant', text });

before(async () => {
  [github, claude] = await Promise.all([fakeGitHub({ ...FILES }), fakeClaude()]);
  app = await start();
  cookie = await login(app.url);
});
after(() => [github, claude, app].forEach(({ server }) => (server.close(), server.closeAllConnections())));
beforeEach(() => {
  Object.assign(claude.state, { requests: [], blocks: [{ text: 'Jawaban.' }], stopReason: 'end_turn', status: 200 });
  Object.assign(github.state, { files: { ...FILES }, status: 200 });
});

test('tanpa login, dokumen dan chat tidak bisa diakses', async () => {
  for (const path of ['/api/status', '/api/docs/apa-saja']) {
    assert.equal((await fetch(app.url + path)).status, 401);
  }
  assert.equal((await post(`${app.url}/api/chat`, { messages: [user('halo')] })).status, 401);
  const forged = `ali_session=${Date.now() + 1e9}.${'0'.repeat(64)}`;
  assert.equal((await fetch(`${app.url}/api/status`, { headers: { cookie: forged } })).status, 401);
  assert.equal(claude.state.requests.length, 0);
});

test('percobaan kata sandi dibatasi', async () => {
  const other = await start();
  const statuses = [];
  for (let i = 0; i < 11; i++) statuses.push((await post(`${other.url}/api/login`, { password: 'salah' })).status);
  assert.deepEqual([statuses[0], statuses[9], statuses[10]], [401, 401, 429]);
  other.server.close();
});

test('cookie sesi tidak bisa dibaca skrip dan tidak ikut ke situs lain', async () => {
  const response = await post(`${app.url}/api/login`, { password: PASSWORD }, { 'x-forwarded-proto': 'https' });
  assert.match(response.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Strict/);
});

test('semua dokumen dikirim dengan kutipan aktif, dan file tak terbaca diberitahukan', async () => {
  await ask([user('Pertanyaan pertama')]);
  const [request] = claude.state.requests;
  const content = request.messages[0].content;
  const documents = content.filter((block) => block.type === 'document');
  assert.deepEqual(documents.map((doc) => doc.title), ['a-catatan', 'b-aturan.pdf']);
  assert.ok(documents.every((doc) => doc.citations.enabled));
  assert.equal(documents[0].source.data, 'Catatan fiktif');
  assert.equal(Buffer.from(documents[1].source.data, 'base64').toString(), FILES['b-aturan.pdf']);
  assert.match(content[0].text, /TIDAK bisa dibaca[\s\S]*c-tabel\.xlsx/);
  assert.equal(content.at(-1).text, 'Pertanyaan pertama');
  assert.equal(github.state.authorization, 'Bearer token-uji');
  assert.equal(request.fallbacks, 'default');
});

test('awalan permintaan tetap sama antar giliran, supaya cache terpakai', async () => {
  await ask([user('Satu')]);
  await ask([user('Satu'), assistant('Jawaban.'), user('Dua')]);
  const [first, second] = claude.state.requests;
  assert.equal(second.system, first.system);
  assert.deepEqual(second.messages[0], first.messages[0]);
  assert.deepEqual(second.messages.slice(1), [
    { role: 'assistant', content: 'Jawaban.' },
    { role: 'user', content: 'Dua' },
  ]);
  assert.deepEqual(first.messages[0].content.at(-2).cache_control, { type: 'ephemeral', ttl: '1h' });
});

test('kutipan membawa judul, halaman, dan bunyi asli', async () => {
  claude.state.blocks = [
    { text: 'Jatahnya ' },
    { text: '21 kue', citations: [pageCitation(1, 2, 3, 'Setiap penghuni mendapat 21 kue ')] },
    { text: ' dan berlanjut', citations: [pageCitation(1, 5, 8, 'lintas halaman')] },
  ];
  const { events } = await ask([user('Berapa jatahnya?')]);
  const [one, range] = events.filter((event) => event.type === 'cite').map((event) => event.citation);
  assert.deepEqual([one.title, one.from, one.to, one.quote], ['b-aturan.pdf', 2, 2, 'Setiap penghuni mendapat 21 kue']);
  assert.deepEqual([range.from, range.to], [5, 7]);
  assert.deepEqual(events.at(-1), { type: 'done', sourced: true, truncated: false });

  const file = await fetch(`${app.url}/api/docs/${one.sha}`, { headers: { cookie } });
  assert.equal(file.headers.get('content-type'), 'application/pdf');
  assert.equal(await file.text(), FILES['b-aturan.pdf']);
});

test('jawaban yang mengaku punya sumber tetap ditandai tanpa kutipan', async () => {
  claude.state.blocks = [{ text: 'Menurut Pasal 99 halaman 12, jatahnya 3 kue.' }];
  const { events } = await ask([user('Berapa jatahnya?')]);
  assert.equal(events.at(-1).sourced, false);
});

test('dokumen gagal dimuat berarti tidak menjawab', async () => {
  github.state.status = 404;
  const other = await start();
  const session = await login(other.url);
  const { status, error } = await ask([user('halo')], other.url, session);
  assert.equal(status, 503);
  assert.match(error, /tidak dijawab/);
  assert.equal(claude.state.requests.length, 0);
  const state = await (await fetch(`${other.url}/api/status`, { headers: { cookie: session } })).json();
  assert.match(state.error, /tidak ditemukan/);
  other.server.close();
});

test('dokumen baru terbaca, file lama tidak diunduh ulang, gangguan GitHub memakai versi lama', async () => {
  const store = new DocStore({ token: 't', repo: 'uji/dokumen', branch: 'main', path: 'DOC', apiUrl: github.url });
  assert.equal((await store.load()).docs.length, 2);
  github.state.blobRequests = 0;
  github.state.files['d-baru.md'] = '# Baru';
  await store.refresh();
  assert.deepEqual((await store.load()).docs.map((doc) => doc.name), ['a-catatan', 'b-aturan.pdf', 'd-baru.md']);
  assert.equal(github.state.blobRequests, 2); // d-baru.md, dan c-tabel.xlsx yang memang tidak disimpan
  github.state.status = 500;
  await assert.rejects(store.refresh());
  assert.equal((await store.load()).docs.length, 3);
  assert.match(store.status().error, /500/);
});

test('kesalahan Claude diterjemahkan tanpa membocorkan rincian internal', async () => {
  for (const [status, expected] of [[401, /ANTHROPIC_API_KEY/], [404, /CLAUDE_MODEL/], [429, /Batas pemakaian/], [400, /600/]]) {
    claude.state.status = status;
    const { events } = await ask([user('halo')]);
    assert.equal(events.at(-1).type, 'error');
    assert.match(events.at(-1).message, expected);
    assert.doesNotMatch(events.at(-1).message, /rahasia internal/);
  }
});

test('penolakan dan jawaban terpotong tidak tampil sebagai jawaban utuh', async () => {
  claude.state.stopReason = 'refusal';
  assert.equal((await ask([user('halo')])).events.at(-1).type, 'error');
  claude.state.stopReason = 'max_tokens';
  assert.equal((await ask([user('halo')])).events.at(-1).truncated, true);
});

test('percakapan tidak valid ditolak, dan batas harian berlaku', async () => {
  for (const messages of [undefined, [], [assistant('x')], [user('a'), user('b'), user('c')], [user('  ')]]) {
    assert.equal((await ask(messages)).status, 400);
  }
  const other = await start({ dailyLimit: 1 });
  const session = await login(other.url);
  assert.equal((await ask([user('satu')], other.url, session)).status, 200);
  assert.equal((await ask([user('dua')], other.url, session)).status, 429);
  other.server.close();
});
