// Pengganti server untuk demo statis. Tidak ada yang dikirim ke mana pun.
const PDF = { sha: 'peraturan-asrama-fiktif.pdf', title: 'Peraturan Asrama (fiktif).pdf' };
const cite = (page, quote) => ({ ...PDF, from: page, to: page, quote });
const JATAH = cite(1, 'Pasal 1. Setiap penghuni mendapat 21 kue setiap bulan.');
const WAKTU = cite(2, 'Pasal 2. Kue dibagikan pukul 16.00 oleh pengurus dapur.');

const ANSWERS = {
  'Berapa jatah kue tiap penghuni, dan kapan dibagikan?': [
    ['Ketentuannya:\n\n| Hal | Isi |\n|---|---|\n| Jatah'],
    [' | 21 kue setiap bulan |\n', JATAH],
    ['| Waktu'],
    [' | Pukul 16.00, oleh pengurus dapur |\n', WAKTU],
  ],
  'Apa sanksi bagi penghuni yang mengambil kue lebih?': [
    ['**Tidak ditemukan di dokumen.** Bagian terdekat hanya mengatur jatahnya: '],
    ['setiap penghuni mendapat 21 kue setiap bulan', JATAH],
    ['.'],
  ],
  'Apa ibu kota Prancis?': [['Dari pengetahuan umum, bukan dari dokumen: ibu kota Prancis adalah Paris.']],
};
const FALLBACK = [
  ['Ini demo tanpa koneksi ke Claude, jadi hanya tiga pertanyaan contoh di halaman awal yang punya jawaban. Versi aslinya menjawab pertanyaan apa saja.'],
];

globalThis.demoQuestions = Object.keys(ANSWERS);

function answer(question, signal) {
  const blocks = ANSWERS[question] ?? FALLBACK;
  const events = blocks.flatMap(([text, citation]) => [
    { type: 'block' },
    ...text.match(/[\s\S]{1,6}/g).map((part) => ({ type: 'text', text: part })),
    ...(citation ? [{ type: 'cite', citation }] : []),
  ]);
  events.push({ type: 'done', sourced: blocks.some(([, citation]) => citation), truncated: false });
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      async pull(controller) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        if (signal?.aborted) return controller.error(signal.reason);
        controller.enqueue(encoder.encode(`${JSON.stringify(events.shift())}\n`));
        if (!events.length) controller.close();
      },
    }),
  );
}

globalThis.fetch = async (path, { body, signal } = {}) => {
  if (path === 'api/chat') return answer(JSON.parse(body).messages.at(-1).text, signal);
  if (path === 'api/status') {
    return Response.json({ docs: [{ sha: PDF.sha, name: PDF.title }], unread: [], checkedAt: Date.now(), error: null });
  }
  return Response.json({ ok: true });
};
