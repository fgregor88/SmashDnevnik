// Čisti izračuni brez DOM-a, da jih lahko preverjajo testi.
export const known = m => m.wins !== null && m.losses !== null;
export const byTime = (a, b) => a.date.localeCompare(b.date) || a.created - b.created;

export function tally(matches) {
  let wins = 0, losses = 0;
  for (const m of matches) if (known(m)) { wins += m.wins; losses += m.losses; }
  const total = wins + losses;
  return { wins, losses, total, pct: total ? Math.round(100 * wins / total) : null };
}

export function group(matches, key) {
  const out = new Map();
  for (const m of matches) {
    const k = m[key];
    if (k === null || k === '') continue;
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(m);
  }
  return [...out].map(([k, list]) => ({ key: k, ...tally(list) })).filter(g => g.total);
}

export const cpuOnly = matches => matches.filter(m => m.mode === 'CPU' && m.level);

export function topCpu(matches) {
  return Math.max(0, ...cpuOnly(matches).filter(m => m.wins > 0).map(m => m.level)) || null;
}

/** Datum, ko je bilo v kateremkoli nizu petih zaporednih dvobojev na nivoju prvič doseženih `need` zmag. */
export function reached(matches, level, need, span = 5) {
  const seq = [];
  for (const m of cpuOnly(matches).filter(m => m.level === level && known(m)).sort(byTime)) {
    for (let i = 0; i < m.wins; i++) seq.push([1, m.date]);
    for (let i = 0; i < m.losses; i++) seq.push([0, m.date]);
  }
  for (let i = 0; i < seq.length; i++) {
    const won = seq.slice(Math.max(0, i - span + 1), i + 1).reduce((n, x) => n + x[0], 0);
    if (won >= need) return { date: seq[i][1] };
  }
  return { date: null, now: seq.slice(-(span - 1)).reduce((n, x) => n + x[0], 0) };
}

export function goals(matches, classics) {
  const cpu = (level, need, title) => {
    const r = reached(matches, level, need);
    return { title, date: r.date, state: r.date ? '' : `${r.now} od ${need}` };
  };
  const done = classics.filter(c => c.finished).sort(byTime);
  const clean = done.find(c => c.fighter === 'Mario' && c.losses === 0);
  const mario = done.filter(c => c.fighter === 'Mario' && c.losses !== null).map(c => c.losses);
  const hard = done.find(c => c.difficulty >= 9.9);
  const nine = cpuOnly(matches).filter(m => m.level === 9 && m.wins > 0).sort(byTime)[0];
  return [
    cpu(6, 3, '3 zmage od 5 na CPU 6'),
    cpu(7, 3, '3 zmage od 5 na CPU 7'),
    cpu(8, 2, '2 zmagi od 5 na CPU 8'),
    { title: 'Classic Mode z Mariem brez poraza', date: clean?.date ?? null,
      state: mario.length ? `najmanj porazov: ${Math.min(...mario)}` : 'še ni začeto' },
    { title: 'Prva zmaga proti CPU 9', date: nine?.date ?? null, state: 'pozneje' },
    { title: 'Classic Mode na 9,9', date: hard?.date ?? null, state: 'pozneje' },
  ];
}

/* ---------- Plan treninga ---------- */
/** Dnevu pripadajo igre od njegovega datuma do naslednjega dne v planu. */
export function planDays(plan) {
  const days = [...(plan?.days ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  return days.map((d, i) => ({ ...d, until: days[i + 1]?.date ?? null }));
}

/** Stanje naloge: cilj se šteje iz vpisanih iger, ročna kljukica ima prednost. */
export function taskState(task, day, { matches, classics, checks }) {
  const g = task.goal, check = checks.find(c => c.id === task.id);
  let now = null;
  if (g) {
    const fits = m => m.date >= day.date && (!day.until || m.date < day.until) && (!g.fighter || m.fighter === g.fighter);
    if (g.count === 'classic') now = classics.filter(c => fits(c) && c.finished).length;
    else {
      const t = tally(matches.filter(m => fits(m) && (!g.mode || m.mode === g.mode) && (!g.level || m.level >= g.level)));
      now = g.count === 'wins' ? t.wins : t.total;
    }
  }
  const met = Boolean(g) && now >= g.need;
  return { now, need: g?.need ?? null, met, done: check ? check.done : met };
}

/** Mejniki po datumih: najvišji na novo premagan CPU vsakega lika, končan Classic Mode in doseženi cilji. */
export function milestones(matches, classics) {
  const out = [], top = new Map(), day = new Map();
  for (const m of cpuOnly(matches).filter(m => m.wins > 0).sort(byTime)) {
    if (m.level <= (top.get(m.fighter) ?? 0)) continue;
    top.set(m.fighter, m.level);
    day.set(`${m.date} ${m.fighter}`, { date: m.date, fighter: m.fighter, text: `prva zmaga na CPU ${m.level}` });
  }
  out.push(...day.values());
  for (const c of classics.filter(c => c.finished).sort(byTime))
    out.push({ date: c.date, fighter: c.fighter, text: `končan Classic Mode${c.losses === 0 ? ' brez poraza' : ''}` });
  for (const g of goals(matches, classics)) if (g.date) out.push({ date: g.date, fighter: null, text: `Cilj dosežen: ${g.title}` });
  return out;
}

export const plural = (n, [one, two, few, many]) => {
  const r = n % 100;
  return `${n} ${r === 1 ? one : r === 2 ? two : r === 3 || r === 4 ? few : many}`;
};
export const WINS = ['zmaga', 'zmagi', 'zmage', 'zmag'];
export const LOSSES = ['poraz', 'poraza', 'porazi', 'porazov'];

export function resultText(m) {
  if (!known(m)) return '?';
  if (m.wins + m.losses === 1) {
    return m.stocksFor !== null ? `${m.stocksFor}–${m.stocksAgainst}` : m.wins ? 'Zmaga' : 'Poraz';
  }
  return `${m.wins} Z, ${m.losses} P`;
}
