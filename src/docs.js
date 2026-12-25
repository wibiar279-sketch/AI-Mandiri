const REFRESH_MS = 5 * 60 * 1000;
// Batas permintaan Claude API 128 MB, dan base64 menambah sepertiga ukuran.
const MAX_TOTAL_BYTES = 90 * 1024 * 1024;

/** Memuat dokumen dari satu folder repo GitHub dan menyimpannya di memori. */
export class DocStore {
  #options;
  #docs = null;
  #unread = [];
  #treeSha = null;
  #checkedAt = 0;
  #error = null;
  #pending = null;

  constructor({ token, repo, branch, path, apiUrl = 'https://api.github.com' }) {
    this.#options = { token, repo, branch, path, apiUrl };
  }

  /** Selalu mengembalikan dokumen, atau melempar error. Tidak pernah kosong diam-diam. */
  async load() {
    if (!this.#docs) {
      await this.refresh();
    } else if (Date.now() - this.#checkedAt > REFRESH_MS) {
      this.refresh().catch(() => {}); // versi lama tetap dipakai; error tampil di status
    }
    return { docs: this.#docs, unread: this.#unread };
  }

  find(sha) {
    return this.#docs?.find((doc) => doc.sha === sha);
  }

  status() {
    return {
      docs: (this.#docs ?? []).map(({ sha, name, kind, size }) => ({ sha, name, kind, size })),
      unread: this.#unread,
      checkedAt: this.#checkedAt || null,
      error: this.#error,
    };
  }

  refresh() {
    this.#pending ??= this.#sync()
      .then(() => {
        this.#error = null;
        this.#checkedAt = Date.now();
      })
      .catch((error) => {
        this.#error = error.message;
        console.error('Gagal memuat dokumen:', error.message);
        throw error;
      })
      .finally(() => {
        this.#pending = null;
      });
    return this.#pending;
  }

  async #sync() {
    const { repo, branch, path } = this.#options;
    const ref = encodeURIComponent(`${branch}:${path}`);
    const tree = await (await this.#get(`/repos/${repo}/git/trees/${ref}?recursive=1`)).json();
    if (tree.sha === this.#treeSha) return;
    if (tree.truncated) throw new Error('Folder dokumen terlalu besar untuk dibaca lengkap.');

    const files = tree.tree
      .filter((entry) => entry.type === 'blob')
      .sort((a, b) => (a.path < b.path ? -1 : 1)); // urutan tetap agar cache Claude terpakai
    const total = files.reduce((sum, file) => sum + file.size, 0);
    if (total > MAX_TOTAL_BYTES) {
      throw new Error('Total ukuran dokumen melebihi 90 MB, batas satu permintaan ke Claude.');
    }

    const docs = [];
    const unread = [];
    for (const file of files) {
      const bytes =
        this.find(file.sha)?.bytes ??
        Buffer.from(await (await this.#get(`/repos/${repo}/git/blobs/${file.sha}`, true)).arrayBuffer());
      const kind = detectKind(bytes);
      if (kind) docs.push({ sha: file.sha, name: file.path, size: file.size, kind, bytes });
      else unread.push(file.path);
    }
    if (!docs.length) throw new Error(`Tidak ada dokumen yang bisa dibaca di ${repo}/${path}.`);
    this.#docs = docs;
    this.#unread = unread;
    this.#treeSha = tree.sha;
  }

  async #get(url, raw = false) {
    const { token, apiUrl, repo, path } = this.#options;
    const response = await fetch(apiUrl + url, {
      headers: {
        authorization: `Bearer ${token}`,
        accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'user-agent': 'ali-chat',
      },
      signal: AbortSignal.timeout(60_000),
    });
    if (response.ok) return response;
    if (response.status === 401) throw new Error('Token GitHub ditolak atau sudah kedaluwarsa.');
    if (response.status === 404) {
      throw new Error(`Folder ${repo}/${path} tidak ditemukan, atau token GitHub tidak punya akses.`);
    }
    throw new Error(`GitHub membalas status ${response.status}.`);
  }
}

/** Jenis ditentukan dari isi, karena nama file bisa tanpa ekstensi. */
export function detectKind(bytes) {
  if (bytes.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (!bytes.length || bytes.includes(0)) return null;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return 'text';
  } catch {
    return null;
  }
}
