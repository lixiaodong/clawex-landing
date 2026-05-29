// ClawEx Phase 0 — landing page server
// Goal: serve landing page + capture email signups + redirect to Stripe prepay
// Stack: Express + better-sqlite3 (file lives on Railway persistent volume)

import express from 'express';
import Database from 'better-sqlite3';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'signups.db');
const STRIPE_LINK = process.env.STRIPE_PAYMENT_LINK || ''; // set in Railway env
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || ''; // gate the /admin/export endpoint

// ensure data dir exists (Railway volume mounts may be empty on first boot)
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS signups (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    email       TEXT NOT NULL,
    source      TEXT,
    capital_usd INTEGER,
    user_agent  TEXT,
    ip          TEXT,
    created_at  TEXT DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_signups_email ON signups(email);
`);

const app = express();
app.set('trust proxy', 1); // we sit behind Railway's proxy
app.use(express.json({ limit: '32kb' }));
app.use(express.urlencoded({ extended: false, limit: '32kb' }));

// --- health ---
app.get('/healthz', (_req, res) => {
  res.json({ ok: true, db: fs.existsSync(DB_PATH), stripe: Boolean(STRIPE_LINK) });
});

// --- email capture ---
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
app.post('/api/signup', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const source = String(req.body?.source || 'landing').slice(0, 64);
  const capital = Number(req.body?.capital_usd) || null;

  if (!EMAIL_RE.test(email) || email.length > 200) {
    return res.status(400).json({ ok: false, error: 'invalid_email' });
  }

  try {
    db.prepare(
      `INSERT INTO signups (email, source, capital_usd, user_agent, ip)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      email,
      source,
      capital,
      String(req.headers['user-agent'] || '').slice(0, 256),
      req.ip
    );
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      // idempotent — treat duplicate as success so we can still send them to Stripe
      return res.json({ ok: true, duplicate: true, stripe: STRIPE_LINK || null });
    }
    console.error('signup insert failed', err);
    return res.status(500).json({ ok: false, error: 'db_error' });
  }

  res.json({ ok: true, stripe: STRIPE_LINK || null });
});

// --- admin export (CSV) — gated by token ---
app.get('/admin/export.csv', (req, res) => {
  if (!ADMIN_TOKEN || req.query.token !== ADMIN_TOKEN) {
    return res.status(401).send('unauthorized');
  }
  const rows = db.prepare('SELECT id,email,source,capital_usd,created_at FROM signups ORDER BY id DESC').all();
  res.type('text/csv');
  res.send(
    'id,email,source,capital_usd,created_at\n' +
      rows.map((r) => `${r.id},${r.email},${r.source ?? ''},${r.capital_usd ?? ''},${r.created_at}`).join('\n')
  );
});

// --- static (landing page) ---
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h', extensions: ['html'] }));

app.listen(PORT, () => {
  console.log(`ClawEx landing listening on :${PORT} (db=${DB_PATH}, stripe=${STRIPE_LINK ? 'set' : 'unset'})`);
});
