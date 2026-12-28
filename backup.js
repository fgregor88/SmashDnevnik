import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FILE = 'smash.json';
// Naslov ni povezan z nobenim računom, zato GitHub samodejnih zapisov ne šteje med prispevke lastnika.
const AUTHOR = { name: 'Smash Dnevnik', email: 'smash-dnevnik@example.com' };
const blobSha = body => createHash('sha1').update(`blob ${body.length}\0`).update(body).digest('hex');
const REASONS = {
  401: 'GitHub žetona ne sprejme. Preveri, ali je pravilno kopiran in ali ni potekel.',
  403: 'Žeton nima pravice za pisanje. Potrebuje Contents: Read and write.',
  404: 'Repozitorija ni ali pa žeton nima dostopa do njega.',
};

/** Po vsaki spremembi z zamikom zapiše vse igre v eno datoteko v zasebnem repozitoriju. */
export function createBackup({ dataDir, content, api = 'https://api.github.com', delay = 30_000, retry = 300_000 }) {
  const path = join(dataDir, 'github.json');
  let config = null, timer, running = Promise.resolve();
  const status = { lastOk: null, error: null };
  try { if (existsSync(path)) config = JSON.parse(readFileSync(path, 'utf8')); } catch { status.error = 'Datoteke github.json ni mogoče prebrati.'; }

  async function call({ token }, url, options = {}, { missingOk, raw } = {}) {
    let res;
    try {
      res = await fetch(api + url, { ...options, signal: AbortSignal.timeout(20_000),
        headers: { authorization: `Bearer ${token}`, accept: `application/vnd.github${raw ? '.raw' : ''}+json`, 'user-agent': 'smash-dnevnik' } });
    } catch { throw new Error('GitHub ni dosegljiv.'); }
    if (missingOk && res.status === 404) return null;
    if (!res.ok) throw new Error(REASONS[res.status] ?? `GitHub je vrnil napako ${res.status}.`);
    return raw ? res.text() : res.json();
  }

  async function upload(target) {
    // Vsakič znova, ker se lahko vidnost repozitorija pozneje spremeni.
    const repo = await call(target, `/repos/${target.repo}`);
    if (repo.private !== true) throw new Error('Repozitorij je javen. Kopija gre samo v zasebnega.');
    const body = Buffer.from(content());
    const url = `/repos/${target.repo}/contents/${FILE}`;
    const old = await call(target, url, {}, { missingOk: true });
    if (old?.sha !== blobSha(body)) {
      await call(target, url, { method: 'PUT', body: JSON.stringify({ message: 'Posodobi igre', content: body.toString('base64'), sha: old?.sha, author: AUTHOR, committer: AUTHOR }) });
    }
  }

  function run(target) {
    const job = running.then(async () => {
      await upload(target);
      Object.assign(status, { lastOk: Date.now(), error: null });
    });
    running = job.catch(() => {});
    return job;
  }

  function schedule(wait = delay) {
    if (!config) return;
    clearTimeout(timer);
    timer = setTimeout(() => run(config).catch(err => {
      status.error = err.message;
      console.error(`Kopija na GitHub ni uspela: ${err.message}`);
      schedule(retry);
    }), wait);
    timer.unref();
  }

  schedule();
  return {
    changed: () => schedule(),
    status: () => ({ repo: config?.repo ?? null, ...status }),
    async connect(repo, token) {
      const target = { repo, token };
      await run(target);
      writeFileSync(path, JSON.stringify(target), { mode: 0o600 });
      config = target;
    },
    disconnect() {
      clearTimeout(timer);
      config = null;
      Object.assign(status, { lastOk: null, error: null });
      rmSync(path, { force: true });
    },
    /** Vsebina datoteke; null, če je ni, in undefined, če povezave ni. */
    read: async file => config ? call(config, `/repos/${config.repo}/contents/${file}`, {}, { missingOk: true, raw: true }) : undefined,
    stop: () => clearTimeout(timer),
  };
}
