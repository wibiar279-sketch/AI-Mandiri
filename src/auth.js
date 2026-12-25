import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const COOKIE = 'ali_session';
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;

const sha256 = (value) => createHash('sha256').update(value).digest();
const equal = (a, b) => timingSafeEqual(sha256(a), sha256(b));

export function createAuth(password) {
  // Kunci diturunkan dari kata sandi: mengganti kata sandi mengeluarkan semua sesi.
  const key = createHmac('sha256', password).update('ali-session').digest();
  const sign = (expires) => createHmac('sha256', key).update(String(expires)).digest('hex');
  const failures = new Map();

  function isValid(req) {
    const cookie = req.headers.cookie?.split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`));
    const [expires, signature] = cookie?.slice(COOKIE.length + 1).split('.') ?? [];
    return Boolean(signature) && Number(expires) > Date.now() && equal(signature, sign(expires));
  }

  const cookieOptions = (req) => ({ httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/' });

  return {
    require(req, res, next) {
      if (isValid(req)) return next();
      res.status(401).json({ error: 'Sesi berakhir. Masuk kembali.' });
    },

    login(req, res) {
      const now = Date.now();
      for (const [ip, entry] of failures) if (entry.until < now) failures.delete(ip);
      const entry = failures.get(req.ip) ?? { count: 0, until: now + WINDOW_MS };
      if (entry.count >= MAX_FAILURES) {
        return res.status(429).json({ error: 'Terlalu banyak percobaan. Coba lagi dalam 15 menit.' });
      }
      if (typeof req.body?.password !== 'string' || !equal(req.body.password, password)) {
        entry.count += 1;
        failures.set(req.ip, entry);
        return res.status(401).json({ error: 'Kata sandi salah.' });
      }
      failures.delete(req.ip);
      const expires = now + SESSION_MS;
      res.cookie(COOKIE, `${expires}.${sign(expires)}`, { ...cookieOptions(req), maxAge: SESSION_MS });
      res.json({ ok: true });
    },

    logout(req, res) {
      res.clearCookie(COOKIE, cookieOptions(req));
      res.json({ ok: true });
    },
  };
}
