// ClawEx Phase 0 — landing page server
// Goal: serve landing page + capture email signups + redirect to Stripe prepay
// Stack: Express + NDJSON file (append-only, no native deps, survives Railway redeploy on volume)

import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import readline from 'node:readline';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'signups.ndjson');
const STRIPE_LINK = process.env.STRIPE_PAYMENT_LINK || ''; // set in Railway env
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || ''; // gates /admin/export

fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, '');

// in-memory email set for O(1) dedup; rebuilt at boot from NDJSON
const seenEmails = new Set();
async function loadEmails() {
  const rl = readline.createInterface({ input: fs.createReadStream(DATA_FILE), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); if (r.email) seenEmails.add(r.email); } catch {}
  }
}
await loadEmails();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '32kb' }));
app.use(express.urlencoded({ extended: false, limit: '32kb' }));

app.get('/healthz', (_req, res) => {
  res.json({
    ok: true,
    signups: seenEmails.size,
    data_file: fs.existsSync(DATA_FILE),
    stripe: Boolean(STRIPE_LINK),
  });
});

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
app.post('/api/signup', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const source = String(req.body?.source || 'landing').slice(0, 64);
  const capital = Number(req.body?.capital_usd) || null;

  if (!EMAIL_RE.test(email) || email.length > 200) {
    return res.status(400).json({ ok: false, error: 'invalid_email' });
  }

  if (seenEmails.has(email)) {
    return res.json({ ok: true, duplicate: true, stripe: STRIPE_LINK || null });
  }

  const record = {
    email,
    source,
    capital_usd: capital,
    user_agent: String(req.headers['user-agent'] || '').slice(0, 256),
    ip: req.ip,
    created_at: new Date().toISOString(),
  };

  try {
    fs.appendFileSync(DATA_FILE, JSON.stringify(record) + '\n');
    seenEmails.add(email);
  } catch (err) {
    console.error('signup write failed', err);
    return res.status(500).json({ ok: false, error: 'write_error' });
  }

  res.json({ ok: true, stripe: STRIPE_LINK || null });
});

app.get('/admin/export.csv', (req, res) => {
  if (!ADMIN_TOKEN || req.query.token !== ADMIN_TOKEN) {
    return res.status(401).send('unauthorized');
  }
  res.type('text/csv');
  res.write('email,source,capital_usd,created_at,user_agent,ip\n');
  const lines = fs.readFileSync(DATA_FILE, 'utf8').split('\n');
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line);
      res.write(`${r.email},${r.source ?? ''},${r.capital_usd ?? ''},${r.created_at},"${(r.user_agent ?? '').replace(/"/g, '""')}",${r.ip ?? ''}\n`);
    } catch {}
  }
  res.end();
});

app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h', extensions: ['html'] }));

app.listen(PORT, () => {
  console.log(`ClawEx landing on :${PORT} (data=${DATA_FILE}, signups=${seenEmails.size}, stripe=${STRIPE_LINK ? 'set' : 'unset'})`);
});
