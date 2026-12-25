import { createHash } from 'node:crypto';
import { createServer } from 'node:http';

export async function listen(handler) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}

/** GitHub tiruan. `files` boleh diubah di tengah tes untuk meniru dokumen baru. */
export async function fakeGitHub(files) {
  const sha = (value) => createHash('sha1').update(value).digest('hex');
  const state = { files, status: 200, blobRequests: 0, authorization: null };
  const { server, url } = await listen((req, res) => {
    state.authorization = req.headers.authorization;
    if (state.status !== 200) return res.writeHead(state.status).end('{}');
    const entries = Object.entries(state.files).map(([path, content]) => ({
      path,
      type: 'blob',
      sha: sha(path + content),
      size: Buffer.byteLength(content),
      content,
    }));
    const blob = req.url.match(/\/git\/blobs\/(\w+)$/);
    if (blob) {
      state.blobRequests += 1;
      return res.end(entries.find((entry) => entry.sha === blob[1]).content);
    }
    const tree = entries.map(({ content, ...entry }) => entry);
    res.end(JSON.stringify({ sha: sha(JSON.stringify(tree)), truncated: false, tree }));
  });
  return { server, url, state };
}

/** Claude tiruan: membalas urutan blok yang ditentukan tes, dalam format SSE Messages API. */
export async function fakeClaude() {
  const state = { requests: [], blocks: [], stopReason: 'end_turn', status: 200, delay: 0 };
  const { server, url } = await listen(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    state.requests.push(JSON.parse(body));
    if (state.status !== 200) {
      res.writeHead(state.status, { 'content-type': 'application/json', 'x-should-retry': 'false' });
      return res.end(JSON.stringify({ type: 'error', error: { type: 'x', message: 'rahasia internal' } }));
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    const usage = { input_tokens: 5, cache_read_input_tokens: 90, cache_creation_input_tokens: 0, output_tokens: 1 };
    send('message_start', {
      message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'uji', content: [], stop_reason: null, usage },
    });
    for (const [index, { text, citations = [] }] of state.blocks.entries()) {
      send('content_block_start', {
        index,
        content_block: { type: 'text', text: '', ...(citations.length && { citations: [] }) },
      });
      for (const part of text.match(/[\s\S]{1,12}/g)) {
        send('content_block_delta', { index, delta: { type: 'text_delta', text: part } });
        if (state.delay) await new Promise((resolve) => setTimeout(resolve, state.delay));
      }
      for (const citation of citations) {
        send('content_block_delta', { index, delta: { type: 'citations_delta', citation } });
      }
      send('content_block_stop', { index });
    }
    send('message_delta', { delta: { stop_reason: state.stopReason }, usage: { output_tokens: 20 } });
    send('message_stop', {});
    res.end();
  });
  return { server, url, state };
}

export const pageCitation = (document_index, start, end, cited_text) => ({
  type: 'page_location',
  document_index,
  document_title: null,
  start_page_number: start,
  end_page_number: end,
  cited_text,
  file_id: null,
});
