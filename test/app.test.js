import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.js';
import { tally, reached, goals, plural, WINS } from '../public/stats.js';
import { FIGHTERS, artOf } from '../public/fighters.js';

const match = (o = {}) => ({ id: 'a1', created: 1, date: '2026-12-25', fighter: 'Link', mode: 'CPU', level: 7, opponent: 'Kirby',
  wins: 1, losses: 0, stocksFor: 3, stocksAgainst: 1, note: '', ...o });

async function start(t, dataDir = mkdtempSync(join(tmpdir(), 'smash-'))) {
  const server = createApp({ dataDir });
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
