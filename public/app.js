import { answerText, toHistory, uniqueCitations } from './citations.js';
import { el, pageLabel, renderAnswer } from './render.js';

const STORAGE_KEY = 'ali-chats';
const SUGGESTIONS = globalThis.demoQuestions ?? [
  'Dokumen apa saja yang tersedia, dan apa isi pokok masing-masing?',
  'Tampilkan semua tenggat waktu yang diatur dalam dokumen, dalam bentuk tabel.',
  'Adakah bagian dokumen yang saling bertentangan atau merujuk lampiran yang tidak tersedia?',
];

const $ = (id) => document.getElementById(id);
const ui = {
  login: $('login'), loginForm: $('login-form'), password: $('password'), loginError: $('login-error'),
  app: $('app'), menu: $('menu'), title: $('chat-title'), history: $('history'), documents: $('documents'),
  sync: $('sync'), scroll: $('scroll'), messages: $('messages'), composer: $('composer'),
  question: $('question'), send: $('send'),
};

let chats = loadChats();
let current = null;
let running = null; // AbortController selama jawaban mengalir
let documentCount = 0;

function loadChats() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? [];
    // Jawaban yang terputus karena halaman ditutup ditandai berhenti, bukan terus menunggu.
    for (const message of saved.flatMap((chat) => chat.messages)) {
      if (message.state === 'streaming') message.state = 'stopped';
    }
    return saved;
  } catch {
    return [];
  }
}

function saveChats() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(chats));
  } catch {
    ui.sync.textContent = 'Riwayat penuh dan tidak tersimpan. Hapus percakapan lama.';
    ui.sync.classList.add('error');
  }
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: options.body ? { 'content-type': 'application/json' } : {},
  });
  if (response.ok) return response;
  const { error } = await response.json().catch(() => ({}));
  if (response.status === 401 && path !== 'api/login') showLogin();
  throw new Error(error ?? 'Server tidak merespons. Coba lagi.');
}

/* ---------- Tampilan ---------- */

function showLogin() {
  ui.app.hidden = true;
  ui.login.hidden = false;
  ui.password.focus();
}

async function showApp() {
  const status = await (await api('api/status')).json();
  ui.login.hidden = true;
  ui.app.hidden = false;
  renderStatus(status);
  renderHistory();
  renderChat();
  resizeQuestion(); // tinggi baru bisa diukur setelah kotaknya tampil
  ui.question.focus();
}

function renderStatus({ docs, unread, checkedAt, error }) {
  documentCount = docs.length;
  ui.documents.replaceChildren(
    ...docs.map((doc) =>
      el('li', {}, el('a', { href: `api/docs/${doc.sha}`, target: '_blank', rel: 'noopener', textContent: doc.name })),
    ),
    ...unread.map((name) => el('li', { className: 'unread', textContent: `${name} (belum terbaca)` })),
  );
  const time = checkedAt && new Date(checkedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  ui.sync.classList.toggle('error', Boolean(error));
  ui.sync.textContent = error
    ? `${error}${docs.length ? ` Memakai versi pukul ${time}.` : ''}`
    : `Dicek dari GitHub pukul ${time}`;
}

function renderHistory() {
  ui.history.replaceChildren(
    ...(chats.length ? [] : [el('li', { className: 'empty', textContent: 'Belum ada percakapan' })]),
    ...chats.map((chat) => {
      const open = el('button', { type: 'button', className: 'open', textContent: chat.title, title: chat.title });
      const remove = el('button', { type: 'button', className: 'quiet remove', textContent: 'Hapus' });
      remove.setAttribute('aria-label', `Hapus ${chat.title}`);
      open.addEventListener('click', () => openChat(chat));
      remove.addEventListener('click', () => removeChat(chat));
      return el('li', { className: chat === current ? 'active' : '' }, open, remove);
    }),
  );
}

function renderChat() {
  ui.title.textContent = current?.title ?? 'Percakapan baru';
  if (!current) {
    ui.messages.replaceChildren(welcome());
    return;
  }
  ui.messages.replaceChildren(...current.messages.map(messageNode));
  ui.scroll.scrollTop = ui.scroll.scrollHeight;
}

function welcome() {
  return el(
    'section',
    { className: 'welcome' },
    el('h1', { textContent: 'Tanya, lalu periksa sumbernya' }),
    el('p', {
      textContent:
        'Jawaban tentang dokumen disertai kutipan dan nomor halaman. Pertanyaan umum juga dijawab, dengan tanda bahwa jawabannya bukan dari dokumen.',
    }),
    el(
      'div',
      { className: 'suggestions' },
      ...SUGGESTIONS.map((text) => {
        const button = el('button', { type: 'button', textContent: text });
        button.addEventListener('click', () => ask(text));
        return button;
      }),
    ),
  );
}

function messageNode(message) {
  if (message.role === 'user') return el('div', { className: 'user', textContent: message.text });
  const node = el('article', { className: 'assistant' });
  updateAnswer(node, message);
  return node;
}

function updateAnswer(node, message) {
  renderAnswer(node, message, { waitingText: `Membaca ${documentCount} dokumen` });
  if (message.state === 'streaming') return;

  const notices = {
    error: message.error,
    stopped: 'Jawaban dihentikan sebelum selesai. Label sumber tidak diberikan.',
    done: message.truncated && 'Jawaban terpotong karena terlalu panjang. Minta lanjutannya.',
  };
  const notice = notices[message.state];
  if (notice) {
    node.append(el('p', { className: `notice ${message.state === 'error' ? 'error' : ''}`, textContent: notice }));
  }

  const actions = el('div', { className: 'actions' });
  if (answerText(message).trim()) {
    const copy = el('button', { type: 'button', className: 'quiet', textContent: 'Salin dengan sumber' });
    copy.addEventListener('click', async () => {
      await navigator.clipboard.writeText(copyText(message));
      copy.textContent = 'Tersalin';
      setTimeout(() => (copy.textContent = 'Salin dengan sumber'), 1500);
    });
    actions.append(copy);
  }
  if (message.state !== 'done' && message === current?.messages.at(-1)) {
    const retry = el('button', { type: 'button', className: 'quiet', textContent: 'Coba lagi' });
    retry.addEventListener('click', () => {
      const [question] = current.messages.splice(-2);
      ask(question.text);
    });
    actions.append(retry);
  }
  node.append(actions);
}

function copyText(message) {
  const { sources } = uniqueCitations(message.blocks);
  const label = message.sourced ? '' : '\n\n(Tanpa kutipan dokumen, periksa sebelum dipakai.)';
  if (!sources.length) return answerText(message) + label;
  const list = sources.map((source) => `- ${source.title}, ${pageLabel(source)}: "${source.quote}"`);
  return `${answerText(message)}\n\nSumber:\n${list.join('\n')}`;
}

/* ---------- Tindakan ---------- */

function openChat(chat) {
  if (running) running.abort();
  current = chat;
  closeMenu();
  renderHistory();
  renderChat();
  ui.question.focus();
}

function removeChat(chat) {
  if (chat === current) openChat(null);
  chats = chats.filter((item) => item !== chat);
  saveChats();
  renderHistory();
}

async function ask(text) {
  if (running) return;
  if (!current) {
    current = { title: text.length > 60 ? `${text.slice(0, 57)}...` : text, messages: [] };
    chats.unshift(current);
  }
  const chat = current;
  chat.messages.push({ role: 'user', text });
  const body = JSON.stringify({ messages: toHistory(chat.messages) });
  const answer = { role: 'assistant', blocks: [], state: 'streaming', sourced: false };
  chat.messages.push(answer);
  saveChats(); // pertanyaan tetap ada bila halaman tertutup di tengah jawaban
  renderHistory();
  renderChat();

  const node = ui.messages.lastElementChild;
  let frame = 0;
  const paint = () => {
    frame = 0;
    const atBottom = ui.scroll.scrollHeight - ui.scroll.scrollTop - ui.scroll.clientHeight < 80;
    updateAnswer(node, answer);
    if (atBottom) ui.scroll.scrollTop = ui.scroll.scrollHeight;
  };

  running = new AbortController();
  const { signal } = running;
  setRunning(true);
  try {
    const response = await api('api/chat', { method: 'POST', body, signal });
    for await (const event of readEvents(response.body)) {
      if (event.type === 'error') throw new Error(event.message);
      applyEvent(answer, event);
      frame ||= requestAnimationFrame(paint);
    }
    if (answer.state === 'streaming') throw new Error('Koneksi terputus sebelum jawaban selesai.');
  } catch (error) {
    answer.state = signal.aborted ? 'stopped' : 'error';
    answer.error = error instanceof TypeError ? 'Tidak bisa terhubung ke server.' : error.message;
  } finally {
    cancelAnimationFrame(frame);
    running = null;
    setRunning(false);
    paint();
    saveChats();
  }
  api('api/status').then((response) => response.json()).then(renderStatus).catch(() => {});
}

function applyEvent(answer, event) {
  if (event.type === 'block') answer.blocks.push({ text: '', citations: [] });
  else if (event.type === 'text') answer.blocks.at(-1).text += event.text;
  else if (event.type === 'cite') answer.blocks.at(-1).citations.push(event.citation);
  else if (event.type === 'done') {
    Object.assign(answer, { state: 'done', sourced: event.sourced, truncated: event.truncated });
  }
}

async function* readEvents(stream) {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    const lines = (buffer + value).split('\n');
    buffer = lines.pop();
    for (const line of lines) if (line) yield JSON.parse(line);
  }
}

function setRunning(active) {
  ui.send.textContent = active ? 'Hentikan' : 'Kirim';
  resizeQuestion();
}

function resizeQuestion() {
  ui.question.style.height = 'auto';
  ui.question.style.height = `${ui.question.scrollHeight}px`;
  ui.send.disabled = !running && !ui.question.value.trim();
}

function closeMenu() {
  document.body.classList.remove('menu-open');
  ui.menu.setAttribute('aria-expanded', 'false');
}

/* ---------- Peristiwa ---------- */

ui.loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  ui.loginError.textContent = '';
  try {
    await api('api/login', { method: 'POST', body: JSON.stringify({ password: ui.password.value }) });
    ui.password.value = '';
    await showApp();
  } catch (error) {
    ui.loginError.textContent = error.message;
  }
});

ui.composer.addEventListener('submit', (event) => {
  event.preventDefault();
  if (running) return running.abort();
  const text = ui.question.value.trim();
  if (!text) return;
  ui.question.value = '';
  ask(text);
});

ui.question.addEventListener('input', resizeQuestion);
ui.question.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  if (!running) ui.composer.requestSubmit();
});

$('new-chat').addEventListener('click', () => openChat(null));
$('logout').addEventListener('click', async () => {
  running?.abort();
  await api('api/logout', { method: 'POST' }).catch(() => {});
  localStorage.removeItem(STORAGE_KEY);
  location.reload();
});
ui.menu.addEventListener('click', () => {
  document.body.classList.add('menu-open');
  ui.menu.setAttribute('aria-expanded', 'true');
});
$('scrim').addEventListener('click', closeMenu);
document.addEventListener('keydown', (event) => event.key === 'Escape' && closeMenu());

showApp().catch((error) => {
  showLogin();
  if (!/Sesi berakhir/.test(error.message)) ui.loginError.textContent = error.message;
});
