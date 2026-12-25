const REQUIRED = {
  ANTHROPIC_API_KEY: 'kunci API dari Claude Console',
  CLAUDE_MODEL: 'ID model Claude yang dipakai',
  GITHUB_TOKEN: 'token GitHub hanya-baca untuk repo dokumen',
  APP_PASSWORD: 'kata sandi masuk aplikasi',
};

export function loadConfig(env = process.env) {
  const missing = Object.keys(REQUIRED).filter((name) => !env[name]?.trim());
  if (missing.length) {
    const list = missing.map((name) => `  - ${name}: ${REQUIRED[name]}`).join('\n');
    throw new Error(`Pengaturan berikut belum diisi:\n${list}`);
  }
  if (env.APP_PASSWORD.length < 12) {
    throw new Error('APP_PASSWORD minimal 12 karakter, karena aplikasi ini membuka dokumen rahasia.');
  }
  const dailyLimit = Number(env.DAILY_QUESTION_LIMIT || 200);
  if (!Number.isInteger(dailyLimit) || dailyLimit < 1) {
    throw new Error('DAILY_QUESTION_LIMIT harus bilangan bulat positif.');
  }
  return {
    apiKey: env.ANTHROPIC_API_KEY.trim(),
    model: env.CLAUDE_MODEL.trim(),
    effort: env.CLAUDE_EFFORT || 'medium',
    password: env.APP_PASSWORD,
    dailyLimit,
    port: Number(env.PORT || 3000),
    docs: {
      token: env.GITHUB_TOKEN.trim(),
      repo: env.DOCS_REPO || 'wibiar279-sketch/ALI',
      branch: env.DOCS_BRANCH || 'main',
      path: env.DOCS_PATH || 'DOC',
    },
  };
}
