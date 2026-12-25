import Anthropic from '@anthropic-ai/sdk';
import { SYSTEM_PROMPT, inventory } from './prompt.js';

const MAX_MESSAGES = 60;
const MAX_CHARS = 400_000;

/** Kesalahan yang pesannya aman ditampilkan ke pengguna. */
export class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** Percakapan harus berselang-seling, dimulai dan diakhiri oleh pengguna. */
export function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length % 2 === 0) {
    throw new UserError('Format percakapan tidak valid.');
  }
  let chars = 0;
  messages.forEach((message, i) => {
    const role = i % 2 === 0 ? 'user' : 'assistant';
    if (message?.role !== role || typeof message.text !== 'string' || !message.text.trim()) {
      throw new UserError('Format percakapan tidak valid.');
    }
    chars += message.text.length;
  });
  if (messages.length > MAX_MESSAGES || chars > MAX_CHARS) {
    throw new UserError('Percakapan ini sudah terlalu panjang. Mulai percakapan baru.');
  }
}

function documentBlock(doc) {
  return {
    type: 'document',
    source:
      doc.kind === 'pdf'
        ? { type: 'base64', media_type: 'application/pdf', data: doc.bytes.toString('base64') }
        : { type: 'text', media_type: 'text/plain', data: doc.bytes.toString('utf8') },
    title: doc.name.slice(0, 200),
    citations: { enabled: true },
  };
}

export function buildRequest({ docs, unread, messages, model, effort }) {
  const documents = docs.map(documentBlock);
  // Dokumen sama untuk semua pengguna, jadi di-cache 1 jam; percakapan di-cache 5 menit.
  documents.at(-1).cache_control = { type: 'ephemeral', ttl: '1h' };

  const [first, ...rest] = messages;
  return {
    model,
    // Bila model utama menolak, Claude API mencoba model cadangan yang disarankan Anthropic.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    max_tokens: 32_000,
    thinking: { type: 'adaptive' },
    output_config: { effort },
    cache_control: { type: 'ephemeral' },
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: inventory(docs, unread) },
          ...documents,
          { type: 'text', text: first.text },
        ],
      },
      ...rest.map(({ role, text }) => ({ role, content: text })),
    ],
  };
}

function toCitation(citation, docs) {
  const doc = docs[citation.document_index];
  if (!doc) return null;
  const result = { sha: doc.sha, title: doc.name, quote: citation.cited_text.trim() };
  if (citation.type === 'page_location') {
    result.from = citation.start_page_number;
    result.to = Math.max(citation.start_page_number, citation.end_page_number - 1); // akhir eksklusif
  }
  return result;
}

/** Mengalirkan jawaban. `send` menerima event kecil yang langsung diteruskan ke browser. */
export async function streamAnswer({ client, request, docs, signal, send }) {
  const stream = client.beta.messages.stream(request, { signal });
  let citations = 0;

  for await (const event of stream) {
    if (event.type === 'content_block_start') {
      if (event.content_block.type === 'text') send({ type: 'block' });
    } else if (event.type === 'content_block_delta') {
      if (event.delta.type === 'text_delta') {
        send({ type: 'text', text: event.delta.text });
      } else if (event.delta.type === 'citations_delta') {
        const citation = toCitation(event.delta.citation, docs);
        if (citation) {
          citations += 1;
          send({ type: 'cite', citation });
        }
      }
    }
  }

  const { stop_reason: stopReason, usage } = await stream.finalMessage();
  if (stopReason === 'refusal') {
    throw new UserError('Claude menolak menjawab pertanyaan ini. Coba susun ulang pertanyaannya.', 422);
  }
  // Label sumber ditentukan di sini oleh jumlah kutipan nyata, bukan oleh pengakuan model.
  send({ type: 'done', sourced: citations > 0, truncated: stopReason === 'max_tokens' });
  return { citations, stopReason, usage };
}

export function explainError(error) {
  if (error instanceof UserError) return error.message;
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return 'Kunci API Claude ditolak. Periksa ANTHROPIC_API_KEY di pengaturan server.';
  }
  if (error instanceof Anthropic.NotFoundError) {
    return 'Model Claude tidak ditemukan. Periksa CLAUDE_MODEL di pengaturan server.';
  }
  if (error instanceof Anthropic.RateLimitError) {
    return 'Batas pemakaian Claude tercapai. Tunggu sebentar, atau periksa batas belanja di Claude Console.';
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return 'Tidak bisa terhubung ke Claude. Coba lagi sebentar lagi.';
  }
  if (error instanceof Anthropic.APIError) {
    if (error.status === 402) return 'Saldo Claude Console habis atau penagihannya bermasalah.';
    if (error.status === 413) return 'Dokumen terlalu besar untuk satu permintaan ke Claude.';
    if (error.status === 400) {
      return 'Claude menolak permintaan ini. Penyebab umum: total halaman PDF lebih dari 600, atau ada PDF yang rusak atau terkunci. Rinciannya ada di log server.';
    }
    return 'Claude sedang sibuk atau bermasalah. Coba lagi sebentar lagi.';
  }
  return 'Terjadi kesalahan di server. Coba lagi.';
}
