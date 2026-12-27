import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBackup } from './backup.js';
import { createTrainer } from './trener.js';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };

const int = (min, max) => v => Number.isInteger(v) && v >= min && v <= max;
const text = (min, max) => v => typeof v === 'string' && v.length >= min && v.length <= max;
const orNull = f => v => v === null || f(v);
const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const isId = v => typeof v === 'string' && /^[\w-]{1,64}$/.test(v);

// Polja so hkrati shema tabele in pravila za preverjanje.
const KINDS = {
  matches: {
    created: ['INTEGER NOT NULL', int(0, Number.MAX_SAFE_INTEGER)], date: ['TEXT NOT NULL', isDate],
    fighter: ['TEXT NOT NULL', text(1, 60)], mode: ['TEXT NOT NULL', v => ['CPU', 'Amiibo', 'Online', 'Prijatelj'].includes(v)],
    level: ['INTEGER', orNull(int(1, 50))], opponent: ['TEXT', orNull(text(1, 60))],
    wins: ['INTEGER', orNull(int(0, 999))], losses: ['INTEGER', orNull(int(0, 999))],
    stocksFor: ['INTEGER', orNull(int(0, 99))], stocksAgainst: ['INTEGER', orNull(int(0, 99))], note: ['TEXT NOT NULL', text(0, 500)],
  },
  classics: {
    created: ['INTEGER NOT NULL', int(0, Number.MAX_SAFE_INTEGER)], date: ['TEXT NOT NULL', isDate],
    fighter: ['TEXT NOT NULL', text(1, 60)], difficulty: ['REAL', orNull(v => typeof v === 'number' && v >= 0 && v <= 9.9)],
    finished: ['INTEGER NOT NULL', v => typeof v === 'boolean'], losses: ['INTEGER', orNull(int(0, 99))], note: ['TEXT NOT NULL', text(0, 500)],
  },
  // Kljukice in opombe k planu treninga; id je id naloge ali dan-LLLL-MM-DD.
  checks: {
    created: ['INTEGER NOT NULL', int(0, Number.MAX_SAFE_INTEGER)], date: ['TEXT NOT NULL', isDate],
    done: ['INTEGER NOT NULL', v => typeof v === 'boolean'], note: ['TEXT NOT NULL', text(0, 500)],
  },
};

class Bad extends Error { constructor(message, status = 400) { super(message); this.status = status; } }

export function createApp({ dataDir, publicDir = fileURLToPath(new URL('public', import.meta.url)), backup: backupOptions, trainer: trainerOptions }) {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, 'smash.db'));
  const upserts = {};
  for (const [kind, fields] of Object.entries(KINDS)) {
    const names = Object.keys(fields);
    db.exec(`CREATE TABLE IF NOT EXISTS ${kind} (id TEXT PRIMARY KEY, ${names.map(n => `${n} ${fields[n][0]}`).join(', ')}) STRICT`);
    upserts[kind] = db.prepare(`INSERT INTO ${kind} (id, ${names.join(', ')}) VALUES (?, ${names.map(() => '?').join(', ')})
      ON CONFLICT(id) DO UPDATE SET ${names.map(n => `${n} = excluded.${n}`).join(', ')}`);
  }

  function put(kind, id, rec) {
    if (!isId(id)) throw new Bad('Neveljaven id.');
    const fields = KINDS[kind];
    const values = Object.keys(fields).map(n => {
      if (!fields[n][1](rec?.[n])) throw new Bad(`Neveljavno polje: ${n}.`);
      return typeof rec[n] === 'boolean' ? Number(rec[n]) : rec[n];
    });
    if (kind === 'matches' && (rec.wins === null) !== (rec.losses === null)) throw new Bad('Zmage in porazi morajo biti zapisani skupaj.');
    upserts[kind].run(id, ...values);
  }

  const state = () => ({
    matches: db.prepare('SELECT * FROM matches ORDER BY date, created').all(),
    classics: db.prepare('SELECT * FROM classics ORDER BY date, created').all().map(c => ({ ...c, finished: Boolean(c.finished) })),
    checks: db.prepare('SELECT * FROM checks ORDER BY date, created').all().map(c => ({ ...c, done: Boolean(c.done) })),
  });

  // Vse ali nič: ena napačna vrstica razveljavi cel uvoz.
  function importAll(data) {
    if (!Array.isArray(data?.matches) || !Array.isArray(data?.classics) || !Array.isArray(data.checks ?? [])) throw new Bad('V datoteki manjkata seznama matches in classics.');
    db.exec('BEGIN');
    try {
      for (const kind of Object.keys(KINDS)) for (const rec of data[kind] ?? []) put(kind, rec?.id, rec);
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); throw err; }
    return { matches: data.matches.length, classics: data.classics.length };
  }

  // Prvi zagon: če je baza prazna in je v mapi s podatki uvoz.json, ga prebere.
  const seed = join(dataDir, 'uvoz.json');
  if (existsSync(seed) && state().matches.length + state().classics.length === 0) {
    const n = importAll(JSON.parse(readFileSync(seed, 'utf8')));
    console.log(`Uvoženo iz uvoz.json: ${n.matches} dvobojev, ${n.classics} iger Classic Mode.`);
  }

  // Ena vrstica na vnos, da so spremembe na GitHubu berljive.
  const backup = createBackup({ dataDir, ...backupOptions, content: () => {
    const { matches, classics, checks } = state();
    const list = rows => `[${rows.map(r => `\n${JSON.stringify(r)}`).join(',')}\n]`;
    return `{"matches":${list(matches)},\n"classics":${list(classics)},\n"checks":${list(checks)}}\n`;
  } });
  const trainer = createTrainer({ dataDir, read: backup.read, ...trainerOptions });

  function csv() {
    const cell = v => {
      let s = String(v ?? '');
      if (typeof v === 'string' && /^[=+\-@\t]/.test(s)) s = `'${s}`;
      return /[";\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
    };
    const rows = state().matches.map(m => [m.date, m.fighter, m.mode, m.level, m.opponent ?? 'ni zapisano', m.wins ?? '?', m.losses ?? '?', m.stocksFor, m.stocksAgainst, m.note]);
    return '\uFEFF' + [['Datum', 'Moj lik', 'Način', 'Nivo CPU', 'Nasprotnik', 'Zmage', 'Porazi', 'Moja življenja', 'Nasprotnikova življenja', 'Opomba'], ...rows]
      .map(r => r.map(cell).join(';')).join('\r\n');
  }

  // Statične datoteke se preberejo ob zagonu, zato pot iz zahteve nikoli ne pride do diska.
  // Slike likov niso del repozitorija: če obstajajo, so v podatkovni mapi pod slike/.
  const files = new Map(), images = join(dataDir, 'slike');
  const load = (dir, wanted) => readdirSync(dir, { recursive: true, withFileTypes: true }).forEach(e => {
    if (!e.isFile() || !wanted(e.name)) return;
    const full = join(e.parentPath, e.name), body = readFileSync(full);
    files.set('/' + full.slice(dir.length).replaceAll('\\', '/').replace(/^\/+/, ''),
      { body, type: TYPES[extname(e.name)] ?? 'application/octet-stream', etag: `"${createHash('sha1').update(body).digest('base64url')}"` });
  });
  if (existsSync(images)) load(images, name => name.endsWith('.webp'));
  load(publicDir, () => true);
  files.set('/', files.get('/index.html'));

  async function body(req) {
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new Bad('Pričakujem JSON.', 415);
    const parts = [];
    let size = 0;
    for await (const p of req) {
      if ((size += p.length) > 5e6) throw new Bad('Preveliko.', 413);
      parts.push(p);
    }
    try { return JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { throw new Bad('Neveljaven JSON.'); }
  }

  async function handle(req, res) {
    const { pathname } = new URL(req.url, 'http://x');
    const send = (status, type, data, extra) => { res.writeHead(status, { 'content-type': type, 'x-content-type-options': 'nosniff', ...extra }); res.end(data); };
    const json = (data, extra) => send(200, 'application/json; charset=utf-8', JSON.stringify(data), { 'cache-control': 'no-store', ...extra });
    const attach = ext => ({ 'cache-control': 'no-store', 'content-disposition': `attachment; filename="smash.${ext}"` });

    if (pathname === '/healthz') { db.prepare('SELECT 1').get(); return json({ ok: true }); }
    if (pathname.startsWith('/api/')) {
      const route = `${req.method} ${pathname}`;
      if (route === 'GET /api/state') return json(state());
      if (route === 'GET /api/export.json') return json(state(), attach('json'));
      if (route === 'GET /api/export.csv') return send(200, 'text/csv; charset=utf-8', csv(), attach('csv'));
      if (route === 'POST /api/import') { const n = importAll(await body(req)); backup.changed(); return json(n); }
      if (route === 'GET /api/trener') return json(await trainer.get(new URL(req.url, 'http://x').searchParams.has('zdaj')));
      if (route === 'GET /api/backup') return json(backup.status());
      if (route === 'DELETE /api/backup') { backup.disconnect(); return json(backup.status()); }
      if (route === 'PUT /api/backup') {
        const { repo, token } = await body(req) ?? {};
        const [, name] = /^(?:https:\/\/github\.com\/)?([\w-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(String(repo ?? '').trim()) ?? [];
        if (!name) throw new Bad('Repozitorij vpiši kot uporabnik/ime ali prilepi njegovo povezavo.');
        if (!/^[\w-]{10,300}$/.test(String(token ?? '').trim())) throw new Bad('Žeton ni videti pravilen.');
        await backup.connect(name, token.trim()).catch(err => { throw new Bad(err.message); });
        trainer.refresh();
        return json(backup.status());
      }
      const [, kind, id] = /^\/api\/(matches|classics|checks)\/([\w-]{1,64})$/.exec(pathname) ?? [];
      if (kind && req.method === 'PUT') { put(kind, id, await body(req)); backup.changed(); return json({ ok: true }); }
      if (kind && req.method === 'DELETE') { db.prepare(`DELETE FROM ${kind} WHERE id = ?`).run(id); backup.changed(); return json({ ok: true }); }
      throw new Bad('Ni najdeno.', 404);
    }
    const file = files.get(pathname);
    if (!file || !['GET', 'HEAD'].includes(req.method)) throw new Bad('Ni najdeno.', 404);
    const head = { etag: file.etag, 'cache-control': 'no-cache' };
    if (req.headers['if-none-match'] === file.etag) { res.writeHead(304, head); return res.end(); }
    send(200, file.type, req.method === 'HEAD' ? undefined : file.body, head);
  }

  const server = createServer((req, res) => handle(req, res).catch(err => {
    if (!err.status) console.error(err);
    if (res.headersSent) return res.destroy();
    res.writeHead(err.status ?? 500, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: err.status ? err.message : 'Napaka strežnika.' }));
  }));
  server.on('close', () => { backup.stop(); trainer.stop(); db.close(); });
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 8080);
  const server = createApp({ dataDir: process.env.DATA_DIR ?? './data' });
  server.listen(port, () => console.log(`Smash dnevnik posluša na vratih ${port}.`));
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { server.close(() => process.exit(0)); server.closeAllConnections(); });
}
