import assert from 'node:assert/strict';
import { test } from 'node:test';
import { marked } from 'marked';
import { placeMarker, toHistory, uniqueCitations } from '../public/citations.js';
import { loadConfig } from '../src/config.js';

test('penanda kutipan tidak merusak Markdown', () => {
  const cases = [
    ['Dua puluh satu kue.', 'Dua puluh satu kue.#'],
    ['selesai.\n\n', 'selesai.#\n\n'],
    ['**tebal**', '**tebal#**'],
    ['butir satu\n- ', 'butir satu#\n- '],
    ['langkah\n2. ', 'langkah#\n2. '],
    [' 21 kue |\n', ' 21 kue# |\n'],
    ['tetap', 'tetap', ''],
  ];
  for (const [text, expected, marker = '#'] of cases) assert.equal(placeMarker(text, marker), expected);
});

test('kutipan di sel terakhir tabel tetap tampil', () => {
  const text = `| A | B |\n|---|---|\n| x${placeMarker(' | 21 kue |\n', '#')}`;
  assert.match(marked.parse(text), /<td>21 kue#<\/td>/);
});

test('kutipan yang sama disatukan, halaman yang sama hanya satu penanda', () => {
  const a = { sha: '1', from: 3, to: 3, quote: 'a' };
  const b = { sha: '1', from: 3, to: 3, quote: 'b' };
  const { sources, markers } = uniqueCitations([{ citations: [a, b] }, { citations: [{ ...a }] }, { citations: [] }]);
  assert.equal(sources.length, 2);
  assert.deepEqual(markers, ['\uE0000\uE001', '\uE0000\uE001', '']);
});

test('jawaban gagal tidak ikut dikirim sebagai riwayat', () => {
  const answer = (text, state) => ({ role: 'assistant', state, blocks: [{ text, citations: [] }] });
  const messages = [
    { role: 'user', text: 'satu' }, answer('jawab', 'done'),
    { role: 'user', text: 'dua' }, answer('setengah', 'error'),
    { role: 'user', text: 'tiga' },
  ];
  assert.deepEqual(toHistory(messages).map((message) => message.text), ['satu', 'jawab', 'tiga']);
});

test('pengaturan yang kurang disebut namanya, kata sandi pendek ditolak', () => {
  const env = { ANTHROPIC_API_KEY: 'a', CLAUDE_MODEL: 'b', GITHUB_TOKEN: 'c', APP_PASSWORD: 'cukup-panjang-123' };
  assert.equal(loadConfig(env).docs.repo, 'wibiar279-sketch/ALI');
  assert.throws(() => loadConfig({ ...env, GITHUB_TOKEN: '' }), /GITHUB_TOKEN/);
  assert.throws(() => loadConfig({ ...env, APP_PASSWORD: 'pendek' }), /12 karakter/);
});
