// Menyusun demo statis di docs/ dari tampilan asli di public/.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));
const copy = (from, to) => cpSync(path(from), path(to), { recursive: true });

copy('public', 'docs');
mkdirSync(path('docs/vendor'), { recursive: true });
copy('node_modules/marked/lib/marked.esm.js', 'docs/vendor/marked.js');
copy('node_modules/dompurify/dist/purify.es.mjs', 'docs/vendor/purify.js');
copy('demo/peraturan-asrama-fiktif.pdf', 'docs/api/docs/peraturan-asrama-fiktif.pdf');
copy('demo/demo.js', 'docs/demo.js');
writeFileSync(path('docs/.nojekyll'), '');

const replacements = [
  ['<title>ALI Chat', '<title>ALI Chat (demo)'],
  ['<div class="brand">ALI Chat', '<div class="brand">ALI Chat (demo)'],
  ['  <script type="module" src="app.js">', '  <script type="module" src="demo.js"></script>\n  <script type="module" src="app.js">'],
  [/<p class="hint">.*<\/p>/, '<p class="hint">Demo: dokumen fiktif, jawaban sudah ditulis sebelumnya, tidak terhubung ke Claude.</p>'],
];
let html = readFileSync(path('public/index.html'), 'utf8');
for (const [from, to] of replacements) {
  const next = html.replace(from, to);
  if (next === html) throw new Error(`Bagian ini tidak ada lagi di public/index.html: ${from}`);
  html = next;
}
writeFileSync(path('docs/index.html'), html);
