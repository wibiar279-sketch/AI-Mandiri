import DOMPurify from './vendor/purify.js';
import { marked } from './vendor/marked.js';
import { placeMarker, uniqueCitations } from './citations.js';

marked.use({ gfm: true, breaks: false });

export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export const pageLabel = ({ from, to }) => (from ? (to > from ? `hal. ${from}–${to}` : `hal. ${from}`) : 'kutipan');

/** Mengubah potongan jawaban dan kutipannya menjadi isi, label sumber, dan daftar kutipan. */
export function renderAnswer(container, message, { waitingText }) {
  const { sources, markers } = uniqueCitations(message.blocks);
  const markdown = message.blocks.map((block, i) => placeMarker(block.text, markers[i])).join('');

  if (!markdown.trim() && message.state === 'streaming') {
    container.replaceChildren(el('p', { className: 'waiting', textContent: waitingText }));
    return;
  }

  const body = el('div', { className: 'body' });
  body.innerHTML = DOMPurify.sanitize(marked.parse(markdown), {
    FORBID_TAGS: ['img', 'style', 'form', 'input', 'button', 'video', 'audio'],
    FORBID_ATTR: ['style', 'id', 'class'],
  });
  for (const link of body.querySelectorAll('a')) Object.assign(link, { target: '_blank', rel: 'noopener noreferrer' });
  for (const table of body.querySelectorAll('table')) {
    const wrap = el('div', { className: 'table-wrap' });
    table.replaceWith(wrap);
    wrap.append(table);
  }

  const items = sources.map((source) => sourceItem(source));
  const list = el(
    'details',
    { className: 'sources', open: Boolean(message.sourcesOpen) },
    el('summary', { textContent: `Kutipan dari dokumen (${sources.length})` }),
    el('ol', {}, ...items),
  );
  list.addEventListener('toggle', () => (message.sourcesOpen = list.open));
  insertChips(body, sources, (index) => {
    list.open = true;
    items.forEach((item, i) => item.classList.toggle('highlight', i === index));
    items[index].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });

  container.replaceChildren();
  if (message.state === 'done') {
    container.append(
      message.sourced
        ? el('div', { className: 'source-label sourced', textContent: 'Ada kutipan dokumen' })
        : el('div', { className: 'source-label unsourced', textContent: 'Tanpa kutipan dokumen, periksa sebelum dipakai' }),
    );
  }
  container.append(body);
  if (sources.length) container.append(list);
}

function sourceItem(source) {
  const page = source.from ? `#page=${source.from}` : '';
  return el(
    'li',
    {},
    el('blockquote', { textContent: source.quote }),
    el('cite', { textContent: `${source.title}, ${source.from ? pageLabel(source) : 'file teks'} ` }),
    el('a', {
      href: `api/docs/${encodeURIComponent(source.sha)}${page}`,
      target: '_blank',
      rel: 'noopener',
      textContent: source.from ? `Buka halaman ${source.from}` : 'Buka file',
    }),
  );
}

function insertChips(body, sources, onOpen) {
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) if (walker.currentNode.data.includes('\uE000')) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const parts = node.data.split(/\uE000(\d+)\uE001/).map((part, i) => {
      if (i % 2 === 0) return part;
      const source = sources[Number(part)];
      const chip = el('button', { type: 'button', className: 'cite', textContent: pageLabel(source), title: source.title });
      chip.addEventListener('click', () => onOpen(Number(part)));
      return chip;
    });
    node.replaceWith(...parts);
  }
}
