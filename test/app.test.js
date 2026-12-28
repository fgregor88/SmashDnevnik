import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { createApp } from '../server.js';
import { problems } from '../trener.js';
import { tally, reached, goals, plural, WINS, planDays, taskState, milestones } from '../public/stats.js';
import { FIGHTERS, artOf } from '../public/fighters.js';

const match = (o = {}) => ({ id: 'a1', created: 1, date: '2026-12-25', fighter: 'Link', mode: 'CPU', level: 7, opponent: 'Kirby',
  wins: 1, losses: 0, stocksFor: 3, stocksAgainst: 1, note: '', ...o });

async function start(t, dataDir = mkdtempSync(join(tmpdir(), 'smash-')), backup, trainer) {
  const server = createApp({ dataDir, backup, trainer });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const stop = () => new Promise(r => { server.close(r); server.closeAllConnections(); });
  t.after(() => server.listening && stop());
  const base = `http://127.0.0.1:${server.address().port}`;
  const send = (method, path, body) => fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  return { base, send, stop, dataDir, state: async () => (await fetch(`${base}/api/state`)).json() };
}

test('vnos preživi ponovni zagon, ponovljen vnos se ne podvoji', async t => {
  const a = await start(t);
  for (const note of ['', 'popravek']) assert.equal((await a.send('PUT', '/api/matches/a1', match({ note }))).status, 200);
  await a.stop();
  const b = await start(t, a.dataDir);
  assert.deepEqual((await b.state()).matches, [match({ note: 'popravek' })]);
  await b.send('DELETE', '/api/matches/a1');
  assert.equal((await b.state()).matches.length, 0);
});

test('neveljavni vnosi so zavrnjeni', async t => {
  const a = await start(t);
  for (const bad of [{ mode: 'x' }, { date: '2026-13-40' }, { wins: null }, { level: 1.5 }, { fighter: '' }])
    assert.equal((await a.send('PUT', '/api/matches/a1', match(bad))).status, 400, JSON.stringify(bad));
  const plain = await fetch(`${a.base}/api/import`, { method: 'POST', body: '{}' });
  assert.equal(plain.status, 415);
  assert.equal((await fetch(`${a.base}/..%2fserver.js`)).status, 404);
});

test('uvoz je vse ali nič, izvoz se da uvoziti nazaj', async t => {
  const a = await start(t);
  assert.equal((await a.send('POST', '/api/import', { matches: [match(), match({ id: 'a2', level: 99 })], classics: [] })).status, 400);
  assert.equal((await a.state()).matches.length, 0);
  const classic = { id: 'c1', created: 1, date: '2026-12-23', fighter: 'Mario', difficulty: 2, finished: true, losses: 1, note: '' };
  await a.send('POST', '/api/import', { matches: [match({ note: '=1+1; "x"' })], classics: [classic] });
  const copy = await (await fetch(`${a.base}/api/export.json`)).json();
  const b = await start(t);
  await b.send('POST', '/api/import', copy);
  assert.deepEqual(await b.state(), await a.state());
  assert.match(await (await fetch(`${a.base}/api/export.csv`)).text(), /"'=1\+1; ""x"""/);
});

test('uvoz.json se prebere samo v prazno bazo', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'smash-'));
  writeFileSync(join(dir, 'uvoz.json'), JSON.stringify({ matches: [match(), match({ id: 'a2' })], classics: [] }));
  const a = await start(t, dir);
  assert.equal((await a.state()).matches.length, 2);
  await a.send('DELETE', '/api/matches/a2');
  await a.stop();
  assert.equal((await (await start(t, dir)).state()).matches.length, 1);
});

test('statistika in cilji', () => {
  const ms = [match({ wins: null, losses: null }), match({ created: 2, wins: 1, losses: 2 }), match({ created: 3, wins: 1 }), match({ created: 4, date: '2026-12-26' })];
  assert.deepEqual(tally(ms), { wins: 3, losses: 2, total: 5, pct: 60 });
  assert.equal(reached(ms, 7, 3).date, '2026-12-26');
  assert.deepEqual(reached(ms, 8, 2), { date: null, now: 0 });
  assert.equal(goals(ms, []).length, 6);
  assert.deepEqual([0, 1, 2, 3, 5, 101].map(n => plural(n, WINS)), ['0 zmag', '1 zmaga', '2 zmagi', '3 zmage', '5 zmag', '101 zmaga']);
  assert.equal(new Set(FIGHTERS.map(f => f.name)).size, FIGHTERS.length);
});

test('slike iz podatkovne mape so na voljo, druge datoteke ne', async t => {
  assert.equal(new Set(FIGHTERS.map(f => f.id)).size, FIGHTERS.length);
  const dir = mkdtempSync(join(tmpdir(), 'smash-'));
  mkdirSync(join(dir, 'slike/art'), { recursive: true });
  for (const f of ['link.webp', 'skrivnost.txt']) writeFileSync(join(dir, 'slike/art', f), 'x');
  const a = await start(t, dir);
  const get = p => fetch(`${a.base}/${p}`);
  const art = await get(artOf('Link'));
  assert.deepEqual([art.status, art.headers.get('content-type')], [200, 'image/webp']);
  for (const p of ['art/skrivnost.txt', 'art/mario.webp', 'smash.db', 'slike/art/link.webp']) assert.equal((await get(p)).status, 404, p);
});

test('kopija na GitHub: samo v zaseben repozitorij, po spremembi, brez nepotrebnih zapisov', async t => {
  const hub = { private: false, file: null, writes: 0, down: false };
  const fake = createServer(async (req, res) => {
    const reply = (code, data) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    let raw = ''; for await (const p of req) raw += p;
    if (hub.down) return reply(500, {});
    if (req.headers.authorization !== 'Bearer github_pat_dober') return reply(401, {});
    if (req.url === '/repos/jaz/igre') return reply(200, { private: hub.private });
    if (req.url !== '/repos/jaz/igre/contents/smash.json') return reply(404, {});
    const sha = hub.file && createHash('sha1').update(`blob ${hub.file.length}\0`).update(hub.file).digest('hex');
    if (req.method === 'GET') return hub.file ? reply(200, { sha }) : reply(404, {});
    const put = JSON.parse(raw);
    if ((put.sha ?? null) !== sha) return reply(409, {});
    hub.by = [put.author, put.committer];
    hub.file = Buffer.from(put.content, 'base64'); hub.writes++;
    reply(200, {});
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  t.after(() => { fake.close(); fake.closeAllConnections(); });
  const options = { api: `http://127.0.0.1:${fake.address().port}`, delay: 30, retry: 60 };
  const until = async f => { for (let i = 0; i < 100; i++) { if (await f()) return; await new Promise(r => setTimeout(r, 20)); } assert.fail('predolgo'); };
  const status = async a => (await fetch(`${a.base}/api/backup`)).json();
  const connect = (a, token, repo = 'https://github.com/jaz/igre') => a.send('PUT', '/api/backup', { repo, token });

  const a = await start(t, undefined, options);
  await a.send('PUT', '/api/matches/a1', match());
  assert.match((await (await connect(a, 'github_pat_dober')).json()).error, /javen/);
  hub.private = true;
  assert.match((await (await connect(a, 'github_pat_napacen')).json()).error, /žetona ne sprejme/);
  assert.equal((await connect(a, 'github_pat_dober', 'x')).status, 400);
  assert.equal((await status(a)).repo, null);
  assert.equal(hub.writes, 0);

  assert.equal((await connect(a, 'github_pat_dober')).status, 200);
  assert.deepEqual(JSON.parse(hub.file), await a.state());
  assert.ok(!JSON.stringify(await status(a)).includes('github_pat'));
  for (const by of hub.by) assert.deepEqual(by, { name: 'Smash Dnevnik', email: 'smash-dnevnik@example.com' });

  hub.down = true;
  await a.send('PUT', '/api/matches/a2', match({ id: 'a2' }));
  await until(async () => (await status(a)).error);
  hub.down = false;
  await until(() => hub.writes === 2);
  assert.equal(JSON.parse(hub.file).matches.length, 2);
  await until(async () => !(await status(a)).error);
  await a.stop();

  const b = await start(t, a.dataDir, options);
  await until(async () => (await status(b)).lastOk);
  assert.equal(hub.writes, 2);
  await b.send('DELETE', '/api/backup');
  assert.equal((await status(b)).repo, null);
});

const coach = (o = {}) => ({
  plan: { title: 'Plan', focus: 'Osnove', days: [
    { date: '2026-12-26', title: 'Link', fighter: 'Link', tasks: [{ id: 't1', text: 'Dve zmagi', goal: { count: 'wins', need: 2, fighter: 'Link', mode: 'CPU', level: 7 } }] },
    { date: '2026-12-28', title: 'Vaja', tasks: [{ id: 't2', text: 'Vračanje' }] }] },
  analyses: [{ id: 'a', date: '2026-12-26', title: 'Prva', summary: 'Gre.', sections: [{ title: 'Dobro', items: ['ščit'] }] }], ...o });

test('naloge se štejejo iz iger v času dneva, kljukica ima prednost', () => {
  const [day, next] = planDays(coach().plan), [task] = day.tasks;
  const state = (matches, checks = []) => taskState(task, day, { matches, classics: [], checks });
  const on = (date, o) => match({ date, ...o });
  const wins = [on('2026-12-26'), on('2026-12-27', { level: 8 })];
  assert.deepEqual(state(wins), { now: 2, need: 2, met: true, done: true });
  assert.equal(state([on('2026-12-25'), on('2026-12-28'), on('2026-12-26', { level: 6 }), on('2026-12-26', { fighter: 'Mario' })]).now, 0);
  assert.equal(state([], [{ id: 't1', done: true }]).done, true);
  assert.equal(state(wins, [{ id: 't1', done: false }]).done, false);
  assert.equal(taskState(next.tasks[0], next, { matches: wins, classics: [], checks: [] }).done, false);
  assert.deepEqual(milestones(wins, []).map(m => [m.date, m.text]), [['2026-12-26', 'prva zmaga na CPU 7'], ['2026-12-27', 'prva zmaga na CPU 8']]);
});

test('napake v trener.json so najdene', () => {
  assert.deepEqual(problems(coach()), []);
  assert.deepEqual(problems({ plan: null, analyses: [] }), []);
  const broken = f => { const c = coach(); f(c); return problems(c).length; };
  assert.ok(broken(c => { c.plan.days[1].tasks[0].id = 't1'; }));
  assert.ok(broken(c => { c.plan.days[0].tasks[0].goal.fighter = 'Donki'; }));
  assert.ok(broken(c => { c.plan.days[1].date = '2026-12-26'; }));
  assert.ok(broken(c => { c.analyses[0].sections = 'x'; }));
  for (const bad of [null, [], {}, { plan: 1, analyses: [null] }]) assert.ok(problems(bad).length, JSON.stringify(bad));
});

test('plan pride z GitHuba, pokvarjen ali izbrisan ne zamenja dobrega, kljukice gredo v kopijo', async t => {
  const hub = { trener: JSON.stringify(coach()), smash: null };
  const fake = createServer(async (req, res) => {
    let raw = ''; for await (const p of req) raw += p;
    if (req.url.endsWith('/contents/trener.json')) { res.writeHead(hub.trener === null ? 404 : 200); return res.end(hub.trener ?? '{}'); }
    if (req.url.endsWith('/contents/smash.json') && req.method === 'GET') { res.writeHead(404); return res.end('{}'); }
    if (req.method === 'PUT') hub.smash = JSON.parse(Buffer.from(JSON.parse(raw).content, 'base64'));
    res.end('{"private":true}');
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  t.after(() => { fake.close(); fake.closeAllConnections(); });
  const options = [{ api: `http://127.0.0.1:${fake.address().port}`, delay: 20 }, { fresh: 0 }];
  const get = async a => (await fetch(`${a.base}/api/trener?zdaj`)).json();

  const a = await start(t, undefined, ...options);
  assert.deepEqual(await get(a), { plan: null, analyses: [], checked: null, error: null });
  await a.send('PUT', '/api/checks/t2', { created: 1, date: '2026-12-28', done: true, note: '' });
  await a.send('PUT', '/api/backup', { repo: 'jaz/igre', token: 'github_pat_dober' });
  assert.deepEqual(hub.smash.checks, [{ id: 't2', created: 1, date: '2026-12-28', done: true, note: '' }]);
  const good = await get(a);
  assert.deepEqual([good.plan, good.analyses, good.error], [coach().plan, coach().analyses, null]);
  for (const [bad, reason] of [['{', /veljaven JSON/], ['{"plan":null}', /analyses/]]) {
    hub.trener = bad;
    const now = await get(a);
    assert.match(now.error, reason);
    assert.deepEqual(now.plan, coach().plan);
  }
  hub.trener = null;
  assert.deepEqual((await get(a)).plan, coach().plan);
  await a.stop();
  await a.send('DELETE', '/api/backup').catch(() => {});
  assert.deepEqual((await get(await start(t, a.dataDir, ...options))).plan, coach().plan);
});
