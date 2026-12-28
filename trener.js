import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIGHTERS } from './public/fighters.js';

export const FILE = 'trener.json';
const EMPTY = { plan: null, analyses: [] };

/** Vrne seznam napak v datoteki, ki jo napiše Claude. Prazen seznam pomeni, da je v redu. */
export function problems(data) {
  const out = [], ids = new Set();
  const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const text = (v, where, max, optional) => {
    if (v === undefined && optional) return;
    if (typeof v !== 'string' || !v.trim() || v.length > max) out.push(`${where}: pričakujem besedilo do ${max} znakov.`);
  };
  const date = (v, where) => {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) out.push(`${where}: datum mora biti LLLL-MM-DD.`);
  };
  const id = (v, where) => {
    if (typeof v !== 'string' || !/^[\w-]{1,64}$/.test(v)) out.push(`${where}: neveljaven id.`);
    else if (ids.has(v)) out.push(`${where}: id ${v} se ponovi.`);
    ids.add(v);
  };
  // Napačno zapisano ime bi tiho pokvarilo štetje dvobojev.
  const fighter = (v, where) => {
    if (v !== undefined && !FIGHTERS.some(f => f.name === v)) out.push(`${where}: lika ${v} ni na seznamu.`);
  };
  const list = (v, where, max, each, optional) => {
    if (v === undefined && optional) return;
    if (!Array.isArray(v) || v.length > max) { out.push(`${where}: pričakujem seznam z največ ${max} vnosi.`); return; }
    v.forEach((x, i) => each(x, `${where}[${i}]`));
  };
  const objects = f => (x, w) => isObject(x) ? f(x, w) : out.push(`${w}: pričakujem objekt.`);
  const count = (v, where, max) => { if (!Number.isInteger(v) || v < 1 || v > max) out.push(`${where}: pričakujem celo število od 1 do ${max}.`); };

  if (!isObject(data)) return ['Datoteka mora biti objekt s poljema plan in analyses.'];
  if (data.plan !== null) objects((p, w) => {
    text(p.title, `${w}.title`, 80);
    text(p.focus, `${w}.focus`, 300);
    list(p.days, `${w}.days`, 1000, objects((d, dw) => {
      date(d.date, `${dw}.date`);
      if (p.days.findIndex(x => x?.date === d.date) !== p.days.indexOf(d)) out.push(`${dw}: dan ${d.date} se ponovi.`);
      text(d.title, `${dw}.title`, 80);
      fighter(d.fighter, `${dw}.fighter`);
      text(d.tip, `${dw}.tip`, 600, true);
      list(d.tasks, `${dw}.tasks`, 12, objects((t, tw) => {
        id(t.id, `${tw}.id`);
        text(t.text, `${tw}.text`, 300);
        if (t.goal === undefined) return;
        if (!isObject(t.goal)) { out.push(`${tw}.goal: pričakujem objekt.`); return; }
        const g = t.goal, gw = `${tw}.goal`;
        if (!['matches', 'wins', 'classic'].includes(g.count)) out.push(`${gw}.count: matches, wins ali classic.`);
        count(g.need, `${gw}.need`, 99);
        fighter(g.fighter, `${gw}.fighter`);
        if (g.mode !== undefined && !['CPU', 'Amiibo', 'Online', 'Prijatelj'].includes(g.mode)) out.push(`${gw}.mode: CPU, Amiibo, Online ali Prijatelj.`);
        if (g.difficulty !== undefined && !(typeof g.difficulty === 'number' && g.difficulty >= 0 && g.difficulty <= 9.9)) out.push(`${gw}.difficulty: število od 0 do 9,9.`);
        if (g.level !== undefined) count(g.level, `${gw}.level`, 50);
      }));
    }));
  })(data.plan, 'plan');
  list(data.analyses, 'analyses', 1000, objects((a, w) => {
    id(a.id, `${w}.id`);
    date(a.date, `${w}.date`);
    text(a.title, `${w}.title`, 100);
    text(a.summary, `${w}.summary`, 400);
    list(a.sections, `${w}.sections`, 12, objects((s, sw) => {
      text(s.title, `${sw}.title`, 80);
      text(s.text, `${sw}.text`, 2000, true);
      list(s.items, `${sw}.items`, 20, (x, iw) => text(x, iw, 600), true);
    }));
  }));
  return out;
}

/** Občasno prebere plan in analize iz zasebnega repozitorija. Zadnja dobra različica ostane na disku. */
export function createTrainer({ dataDir, read, every = 300_000, fresh = 15_000 }) {
  const path = join(dataDir, FILE);
  let data = EMPTY, running = null, last = 0;
  const status = { checked: null, error: null };
  try {
    const old = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : EMPTY;
    if (!problems(old).length) data = old;
  } catch { /* pokvarjena kopija: nadomesti jo naslednji prenos */ }

  async function pull() {
    last = Date.now();
    try {
      const raw = await read(FILE);
      if (raw !== undefined) {
        // Izbrisana datoteka ne pobriše zadnje dobre različice.
        if (raw !== null) {
          let next;
          try { next = JSON.parse(raw); } catch { throw new Error(`Datoteka ${FILE} ni veljaven JSON.`); }
          const [first] = problems(next);
          if (first) throw new Error(`Datoteka ${FILE} ima napako. ${first}`);
          if (JSON.stringify(next) !== JSON.stringify(data)) { data = next; writeFileSync(path, raw); }
        }
        Object.assign(status, { checked: Date.now(), error: null });
      }
    } catch (err) {
      if (status.error !== err.message) console.error(`Prenos plana ni uspel: ${err.message}`);
      status.error = err.message;
    }
  }
  const refresh = () => running ??= pull().finally(() => { running = null; });
  const timer = setInterval(refresh, every);
  timer.unref();
  refresh();

  return {
    /** Ob odprtju zavihka preveri takoj, a ne pogosteje kot na nekaj sekund. */
    async get(now) {
      if (now && (running || Date.now() - last >= fresh)) await refresh();
      return { ...data, ...status };
    },
    refresh,
    stop: () => clearInterval(timer),
  };
}

// Preverjanje pred objavo: node trener.js pot/do/trener.json
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = problems(JSON.parse(readFileSync(process.argv[2], 'utf8')));
  console.log(found.length ? found.join('\n') : 'V redu.');
  process.exitCode = found.length ? 1 : 0;
}
