// Logika murni tanpa DOM, supaya bisa diuji langsung di Node.

/**
 * Menaruh penanda kutipan di ujung teks yang dikutip, sebelum penutup Markdown
 * (spasi, `|`, `**`, atau awal butir berikutnya), supaya tabel dan daftar tidak rusak.
 */
export function placeMarker(text, marker) {
  if (!marker) return text;
  const trailing = /(?:\s*\n[ \t]*(?:[-*+>]|\d+[.)]|#{1,6})?[ \t]*|[\s|*_]+)$/;
  let end = text.length;
  for (let match; end > 0 && (match = trailing.exec(text.slice(0, end))) && match[0]; ) end = match.index;
  return text.slice(0, end) + marker + text.slice(end);
}

/** Menyatukan kutipan yang sama, dan membuat penanda untuk tiap potongan jawaban. */
export function uniqueCitations(blocks) {
  const sources = [];
  const indexes = new Map();
  const markers = blocks.map((block) => {
    const shown = new Set();
    let marker = '';
    for (const citation of block.citations) {
      const key = JSON.stringify([citation.sha, citation.from, citation.to, citation.quote]);
      if (!indexes.has(key)) {
        indexes.set(key, sources.length);
        sources.push(citation);
      }
      const place = `${citation.sha}:${citation.from}:${citation.to}`;
      if (shown.has(place)) continue; // satu penanda per halaman; semua kutipannya tetap ada di daftar
      shown.add(place);
      marker += `\uE000${indexes.get(key)}\uE001`;
    }
    return marker;
  });
  return { sources, markers };
}

export function answerText(message) {
  return message.blocks.map((block) => block.text).join('');
}

/** Riwayat yang dikirim ke server: hanya tanya jawab yang selesai, lalu pertanyaan terakhir. */
export function toHistory(messages) {
  const history = [];
  messages.forEach((message, i) => {
    const answer = messages[i + 1];
    if (message.role !== 'user') return;
    if (i === messages.length - 1) history.push({ role: 'user', text: message.text });
    else if (answer?.role === 'assistant' && answer.state !== 'error' && answerText(answer).trim()) {
      history.push({ role: 'user', text: message.text }, { role: 'assistant', text: answerText(answer) });
    }
  });
  return history;
}
