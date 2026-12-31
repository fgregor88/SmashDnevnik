import { FIGHTERS, icon, artOf, numberOf } from './fighters.js';
import { openStore, newId } from './store.js';
import { tally, group, cpuOnly, topCpu, goals, known, byTime, plural, WINS, LOSSES, resultText, planDays, taskState, milestones } from './stats.js';

const $ = s => document.querySelector(s);
const view = $('#view'), sheet = $('#sheet'), toastBox = $('#toast');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const saved = (() => { try { return JSON.parse(localStorage.getItem('smash-ui')) ?? {}; } catch { return {}; } })();
const ui = { tab: 'vnos', fighter: '', opponent: '', mode: 'CPU', level: 7, filter: '', ...saved };
const keep = () => { try { localStorage.setItem('smash-ui', JSON.stringify(ui)); } catch { /* zasebni način */ } };

const MODES = ['CPU', 'Amiibo', 'Online', 'Prijatelj'];
const UNKNOWN = 'ni zapisano';
let data = { matches: [], classics: [], checks: [] }, store, status = { online: true, waiting: 0 }, loaded = false;

/* Datumi: vedno lokalni dan, nikoli UTC. */
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => iso(new Date());
const nice = s => s.split('-').map(Number).reverse().join('. ');
const dayName = s => {
  const y = new Date(); y.setDate(y.getDate() - 1);
  return s === today() ? 'Danes' : s === iso(y) ? 'Včeraj' : nice(s);
};
const score = t => `${t.wins}–${t.losses}`;
const options = (list, value) => list.map(([v, t]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(t)}</option>`).join('');

/* ---------- Vnos ---------- */
const PAD = [[3, 0], [3, 1], [3, 2], null, [2, 3], [1, 3], [0, 3], null];

const art = name => artOf(name) ? `<img src="${artOf(name)}" alt="" draggable="false" data-num="${numberOf(name)}">` : '';
// Ikona in ime ostaneta skupaj v isti vrstici.
const who = name => `<span class="who">${icon(name)}${esc(name)}</span>`;

function viewEntry() {
  const { opponent, mode, level } = ui, fighter = ui.fighter || 'Mario';
  const now = tally(data.matches.filter(m => m.date === today()));
  const same = tally(data.matches.filter(m => m.fighter === fighter && m.mode === mode && (mode !== 'CPU' || m.level === level)));
  const where = mode === 'CPU' ? `CPU ${level}` : mode;
  const pad = (from, win) => PAD.slice(from, from + 4).map(p => p
    ? `<button class="${win ? 'w' : 'l'}" data-act="save" data-win="${+win}" data-for="${p[0]}" data-against="${p[1]}" aria-label="${win ? 'Zmaga' : 'Poraz'} ${p[0]} proti ${p[1]}">${p[0]}–${p[1]}</button>`
    : `<button class="${win ? 'w' : 'l'} plain" data-act="save" data-win="${+win}" aria-label="${win ? 'Zmaga' : 'Poraz'} brez zapisanega izida">${win ? 'Zmaga' : 'Poraz'}</button>`).join('');
  return `
  <div class="versus">
    <button class="me" data-act="pick" data-who="fighter">${art(fighter)}<span>Jaz</span><b>${esc(fighter)}</b></button>
    <button class="foe" data-act="pick" data-who="opponent">${art(opponent) || '<i aria-hidden="true">?</i>'}<b>${esc(opponent || 'Izberi')}</b><span>${esc(opponent ? where : 'Nasprotnik')}</span></button>
  </div>
  <div class="wrap">
    <div class="row modes" role="group" aria-label="Način">${MODES.map(m => `<button data-act="mode" data-v="${m}" aria-pressed="${m === mode}">${m}</button>`).join('')}</div>
    ${mode === 'CPU' ? `<div class="levels"><span>Nivo</span><div class="row" role="group" aria-label="Nivo CPU">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-act="level" data-v="${n}" aria-pressed="${n === level}">${n}</button>`).join('')}</div></div>` : ''}
    <div class="pad"><h2>Zmaga</h2>${pad(0, true)}<h2>Poraz</h2>${pad(4, false)}</div>
    <p class="context"><b>${esc(fighter)}, ${esc(where)}:</b> ${same.total ? `${plural(same.wins, WINS)}, ${plural(same.losses, LOSSES)}` : 'še brez dvobojev'}<br>
    <b>Danes:</b> ${now.total ? `${plural(now.wins, WINS)}, ${plural(now.losses, LOSSES)}` : 'še nič vpisanega'}</p>
    ${offline()}${installHint()}
  </div>`;
}

const offline = () => status.waiting && !status.online
  ? `<p class="note" style="margin-top:14px">Ni povezave s strežnikom. Na telefonu čaka: ${status.waiting}. Pošlje se samodejno.</p>` : '';

function installHint() {
  const ios = /iPhone|iPad/.test(navigator.userAgent);
  if (!ios || ui.noHint || !store || store.preview || navigator.standalone || matchMedia('(display-mode: standalone)').matches) return '';
  return `<div class="note" style="margin-top:14px"><span>Za celozaslonski način v Safariju izberi Skupna raba in nato »Dodaj na začetni zaslon«.</span><button data-act="nohint">Skrij</button></div>`;
}

function saveMatch(b) {
  const win = b.dataset.win === '1';
  const m = {
    id: newId(), created: Date.now(), date: today(), fighter: ui.fighter || 'Mario', mode: ui.mode,
    level: ui.mode === 'CPU' ? ui.level : null, opponent: ui.opponent || null,
    wins: win ? 1 : 0, losses: win ? 0 : 1,
    stocksFor: b.dataset.for ? +b.dataset.for : null, stocksAgainst: b.dataset.against ? +b.dataset.against : null, note: '',
  };
  store.put('matches', m);
  const foe = ui.opponent;
  ui.opponent = '';
  keep(); render();
  toast(`${win ? 'Zmaga' : 'Poraz'}${m.stocksFor !== null ? ` ${resultText(m)}` : ''}${foe ? `, ${foe}` : ''}`, [
    ['Opomba', () => editMatch(m, true)],
    ['Razveljavi', () => { store.remove('matches', m.id); ui.opponent = foe; keep(); render(); }],
  ]);
}

/* ---------- Pregled ---------- */
function bars(rows, label, short) {
  const max = Math.max(...rows.map(r => r.total));
  return rows.map(r => `<div class="bar${short ? ' short' : ''}"><span>${label(r.key)}</span><div class="t" title="${plural(r.wins, WINS)}, ${plural(r.losses, LOSSES)}">${r.wins ? `<i style="width:${100 * r.wins / max}%"></i>` : ''}${r.losses ? `<i class="l" style="width:${100 * r.losses / max}%"></i>` : ''}</div><span class="n">${score(r)}</span></div>`).join('');
}

function viewStats() {
  const names = [...new Set([...data.matches].sort(byTime).reverse().map(m => m.fighter))];
  if (!names.includes(ui.filter)) ui.filter = '';
  const list = ui.filter ? data.matches.filter(m => m.fighter === ui.filter) : data.matches;
  const t = tally(list), top = topCpu(list);
  const levels = group(cpuOnly(list), 'level').sort((a, b) => b.key - a.key);
  const fighters = group(data.matches, 'fighter').sort((a, b) => b.total - a.total);
  const foes = group(list, 'opponent').sort((a, b) => b.losses - a.losses || b.total - a.total).slice(0, 12);
  const missing = list.filter(m => !known(m)).length;
  const key = '<div class="key"><span>Zmage</span><span>Porazi</span></div>';
  return `
  <header class="head"><div class="wrap"><h1>${esc(ui.filter || 'Pregled')}</h1>
    <div class="figures"><div><b>${t.pct === null ? '–' : `${t.pct} %`}</b><span>uspešnost</span></div>
    <div><b>${score(t)}</b><span>zmage, porazi</span></div><div><b>${top ?? '–'}</b><span>najvišji CPU</span></div></div></div></header>
  <div class="wrap">
    <div class="chips" role="group" aria-label="Lik">${['', ...names].map(n => `<button data-act="filter" data-v="${esc(n)}" aria-pressed="${n === ui.filter}">${n ? who(n) : 'Vsi liki'}</button>`).join('')}</div>
    ${levels.length ? `<section><h2>Po nivojih CPU</h2>${key}${bars(levels, k => `CPU ${k}`, true)}</section>` : '<p class="hint">Ko vpišeš prvi dvoboj, se tu pokažejo rezultati.</p>'}
    ${!ui.filter && fighters.length ? `<section><h2>Po mojih likih</h2>${bars(fighters, who)}</section>` : ''}
    ${foes.length ? `<section><h2>Po nasprotnikih</h2><p class="hint">Najprej tisti, ki so te premagali.</p>${bars(foes, who)}</section>` : ''}
    ${missing ? `<p class="hint">Vnosov brez zapisanega izida: ${missing}. V seštevke niso všteti.</p>` : ''}
    <section><h2>Cilji</h2>${goals(data.matches, data.classics).map(g => `<div class="goal${g.date ? ' done' : ''}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/>${g.date ? '<path d="M7.500 12.500l3 3 6-6.500"/>' : ''}</svg><span>${esc(g.title)}</span><small>${esc(g.date ? nice(g.date) : g.state)}</small></div>`).join('')}</section>
    <section><h2>Podatki</h2>
      <button class="act main" data-act="copy">Kopiraj povzetek za Clauda</button>
      ${store?.preview ? '' : `<a class="act" href="api/export.csv" target="_blank" rel="noopener">Izvozi CSV za preglednico</a>
      <a class="act" href="api/export.json" target="_blank" rel="noopener">Varnostna kopija (JSON)</a>
      <button class="act" data-act="import">Uvozi iz varnostne kopije</button><input id="file" type="file" accept=".json,application/json" hidden>`}
    </section>
    ${store?.preview || !copyState ? '' : `<section><h2>Dostop za Clauda</h2><p class="hint">${esc(copyText())}</p><button class="act" data-act="backup">${copyState.repo ? 'Uredi povezavo' : 'Poveži z GitHubom'}</button></section>`}${offline()}
  </div>`;
}

/* Stanje kopije na GitHubu; null, dokler ga strežnik ne pove. */
let copyState = null;
const copyText = () => {
  if (!copyState.repo) return 'Vsako spremembo lahko aplikacija sama shrani v tvoj zaseben GitHub repozitorij. Claude jih od tam prebere za analizo.';
  if (copyState.error) return `Kopija v ${copyState.repo} ni uspela: ${copyState.error} Poskusim znova čez nekaj minut.`;
  if (!copyState.lastOk) return `Povezano z ${copyState.repo}. Prva kopija po zagonu sledi v pol minute.`;
  const d = new Date(copyState.lastOk);
  return `Povezano z ${copyState.repo}. Zadnja kopija: ${nice(iso(d))} ob ${d.getHours()}.${String(d.getMinutes()).padStart(2, '0')}.`;
};
async function loadCopy() {
  if (!store || store.preview) return;
  try { copyState = await store.backup(); } catch { return; }
  if (ui.tab === 'pregled') render();
}

function editBackup() {
  const old = copyState.repo;
  open('Dostop za Clauda', `<form class="body">
    <label>Zaseben repozitorij<input name="repo"${old ? '' : ' data-focus'} required autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="uporabnik/ime" value="${esc(old)}"></label>
    <label>GitHub žeton<input name="token"${old ? ' data-focus' : ''} type="password" required autocomplete="off" placeholder="github_pat_…"></label>
    <p class="hint">Žeton naj velja samo za ta repozitorij, s pravico Contents: Read and write. Ostane na tvojem strežniku.</p>
    <p class="hint" role="alert"></p><button class="act main">Poveži</button>${old ? '<button type="button" class="act warn" data-off>Prekini povezavo</button>' : ''}</form>`);
  const el = sheet.querySelector('form'), say = t => { el.querySelector('[role=alert]').textContent = t; };
  const send = async (...args) => {
    const buttons = el.querySelectorAll('button');
    buttons.forEach(b => { b.disabled = true; });
    say('Preverjam …');
    try {
      copyState = await store.backup(...args);
      sheet.close(); render();
      toast(copyState.repo ? 'Povezano, igre so shranjene na GitHub.' : 'Povezava je prekinjena.');
    } catch (err) { say(err.message); }
    buttons.forEach(b => { b.disabled = false; });
  };
  el.onsubmit = e => { e.preventDefault(); send('PUT', Object.fromEntries(new FormData(el))); };
  if (old) el.querySelector('[data-off]').onclick = () => send('DELETE');
}

function summary() {
  const t = tally(data.matches);
  const line = (rows, name) => rows.map(r => `${name(r.key)}: ${score(r)}`).join(', ');
  const last = [...data.matches].sort(byTime).slice(-30);
  return [
    `Smash Ultimate, stanje ${nice(today())}: ${score(t)} (zmage–porazi)`,
    `Po nivojih: ${line(group(cpuOnly(data.matches), 'level').sort((a, b) => a.key - b.key), k => `CPU ${k}`)}`,
    `Po likih: ${line(group(data.matches, 'fighter'), k => k)}`,
    '', `Zadnjih ${last.length} vnosov:`,
    ...last.map(m => `${nice(m.date)} | ${m.fighter} | ${m.mode}${m.level ? ` ${m.level}` : ''} | proti ${m.opponent || UNKNOWN} | ${resultText(m)}${m.note ? ` | ${m.note}` : ''}`),
    ...(data.classics.length ? ['', 'Classic Mode:', ...[...data.classics].sort(byTime).map(c => `${nice(c.date)} | ${c.fighter} | težavnost ${dec(c.difficulty)} | ${c.finished ? 'končano' : 'ni končano'} | porazi: ${c.losses ?? '?'}${c.note ? ` | ${c.note}` : ''}`)] : []),
  ].join('\n');
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* prek HTTP clipboard ne obstaja */ }
  const t = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
  t.style.cssText = 'position:fixed;top:0;opacity:0';
  document.body.append(t);
  t.select(); t.setSelectionRange(0, text.length);
  const ok = document.execCommand('copy');
  t.remove();
  return ok;
}

/* ---------- Trener ---------- */
/* Plan in analize napiše Claude, kljukice in opombe pa gredo z igrami nazaj k njemu. */
let coach = null, coachOffline = false;
const openDays = new Set();
// Besedilo je tuje: najprej ubežimo znake, šele nato dovolimo **krepko**.
const rich = s => esc(s).replace(/(\d) %/g, '$1\u00a0%').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
const seen = id => (ui.seen ?? []).includes(id);
const WEEK = ['nedelja', 'ponedeljek', 'torek', 'sreda', 'četrtek', 'petek', 'sobota'];
const planName = s => {
  const [y, m, d] = s.split('-').map(Number), t = new Date(); t.setDate(t.getDate() + 1);
  return s === today() ? 'Danes' : s === iso(t) ? 'Jutri' : `${WEEK[new Date(y, m - 1, d).getDay()]}, ${d}. ${m}.`.replace(/^./, c => c.toUpperCase());
};

async function loadCoach() {
  if (!store || store.preview) return;
  try { coach = await store.coach(); coachOffline = false; } catch { coachOffline = true; }
  coachBadge();
  if (ui.tab === 'trener') render();
}
const coachBadge = () => $('#tabs [data-tab=trener]').classList.toggle('new', Boolean(coach?.analyses.some(a => !seen(a.id))));

const dayState = d => d.tasks.map(t => taskState(t, d, data));
const dayNote = d => data.checks.find(c => c.id === `dan-${d.date}`)?.note ?? '';

function dayBody(d) {
  return `${d.tasks.map(t => {
    const s = taskState(t, d, data), enter = t.goal && !s.met && d.date <= today() && (!d.until || today() < d.until);
    return `<div class="task${s.done ? ' done' : ''}"><button class="tick" data-act="check" data-id="${esc(t.id)}" role="checkbox" aria-checked="${s.done}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/>${s.done ? '<path d="M7.500 12.500l3 3 6-6.500"/>' : ''}</svg>
      <span>${rich(t.text)}${s.need ? `<small>${Math.min(s.now, s.need)} od ${s.need}</small>` : ''}</span></button>
      ${enter ? `<button class="go" data-act="enter" data-id="${esc(t.id)}">Vnesi</button>` : ''}</div>`;
  }).join('')}
  ${d.tip ? `<p class="tip">${rich(d.tip)}</p>` : ''}
  ${dayNote(d) ? `<p class="said"><b>Tvoja opomba:</b> ${esc(dayNote(d))}</p>` : ''}
  <button class="act" data-act="daynote" data-date="${d.date}">${dayNote(d) ? 'Uredi opombo' : 'Kako je šlo?'}</button>`;
}

const dayRow = (d, label) => {
  const s = dayState(d);
  return `<details class="plan" data-date="${d.date}"${openDays.has(d.date) ? ' open' : ''}><summary><span>${label ? `<small>${esc(label)}</small>` : ''}<strong>${d.fighter ? icon(d.fighter) : ''}${esc(d.title)}</strong></span><b>${s.filter(x => x.done).length} od ${s.length}</b></summary><div>${dayBody(d)}</div></details>`;
};

const analysisCard = a => `<button class="entry" data-act="analysis" data-id="${esc(a.id)}"><small>Analiza, ${esc(nice(a.date))}</small><strong>${esc(a.title)}</strong><span>${rich(a.summary)}</span></button>`;

function viewCoach() {
  const days = planDays(coach?.plan), analyses = coach?.analyses ?? [];
  const head = `<header class="head"><div class="wrap"><h1>Trener</h1>${coach?.plan ? `<p>${rich(coach.plan.focus)}</p>` : ''}</div></header>`;
  const trouble = coach?.error ? `<p class="note">Zadnji prenos ni uspel: ${esc(coach.error)}</p>`
    : coachOffline ? '<p class="note">Ni povezave s strežnikom. Prikazan je zadnji shranjeni plan.</p>' : '';
  if (!days.length && !analyses.length) {
    const linked = coach?.checked;
    return `${head}<div class="wrap">${trouble}<p class="hint">${store?.preview ? 'Trener deluje samo v aplikaciji na strežniku.'
      : linked ? 'Tu se pokažejo plan treninga in analize, ko jih Claude pripravi. V pogovoru ga prosi za analizo.'
      : 'Za plan in analize aplikacija potrebuje povezavo z GitHubom. Urediš jo na zavihku Pregled, Dostop za Clauda.'}</p></div>`;
  }
  const main = days.find(d => d.date === today()) ?? days.find(d => d.date > today()) ?? null;
  const later = days.filter(d => d !== main && d.date > today());
  const log = new Map(), add = (date, kind, html) => {
    if (!log.has(date)) log.set(date, { analysis: '', day: '', mark: '' });
    log.get(date)[kind] += html;
  };
  for (const a of analyses) if (seen(a.id)) add(a.date, 'analysis', analysisCard(a));
  for (const d of days) if (d !== main && d.date <= today()) add(d.date, 'day', dayRow(d, 'Trening'));
  for (const m of milestones(data.matches, data.classics)) add(m.date, 'mark', `<p class="mark"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.700 5.800 6.300.8-4.600 4.400 1.200 6.300L12 17.200 6.400 20.300l1.200-6.300L3 9.600l6.300-.8z"/></svg><span>${m.fighter ? `${who(m.fighter)}: ` : ''}${esc(m.text)}</span></p>`);
  // Neprebrane so na vrhu, da je jasno, kaj pomeni pika na zavihku.
  const unread = analyses.filter(a => !seen(a.id)).reverse();
  return `${head}<div class="wrap">${trouble}
    ${unread.length ? `<section class="unread"><h2>${unread.length > 1 ? 'Neprebrane analize' : 'Nova analiza'}</h2>${unread.map(analysisCard).join('')}</section>` : ''}
    ${main ? `<section><h2>${esc(planName(main.date))}: ${esc(main.title)}</h2>${dayBody(main)}</section>` : days.length ? '<p class="hint">Plan je zaključen. Prosi Clauda za analizo in nov plan.</p>' : ''}
    ${later.length ? `<section><h2>${esc(coach.plan.title)}</h2>${later.map(d => dayRow(d, planName(d.date))).join('')}</section>` : ''}
    <section><h2>Dnevnik napredka</h2>${[...log].sort((a, b) => b[0].localeCompare(a[0])).map(([date, x]) => `<h3 class="date">${esc(dayName(date))}</h3>${x.analysis}${x.day}${x.mark}`).join('')}</section>
    ${offline()}</div>`;
}

const findTask = id => planDays(coach?.plan).flatMap(d => d.tasks.map(t => [t, d])).find(([t]) => t.id === id);

function toggleTask(id) {
  const [task, day] = findTask(id), s = taskState(task, day, data);
  // Kljukica, ki pove isto kot štetje iger, ni potrebna.
  if (!s.done === s.met) store.remove('checks', id);
  else store.put('checks', { id, created: Date.now(), date: today(), done: !s.done, note: '' });
}

function enterTask(id) {
  const { goal } = findTask(id)[0];
  if (goal.count === 'classic') return editClassic(null, goal);
  if (goal.fighter) ui.fighter = goal.fighter;
  if (goal.mode) ui.mode = goal.mode;
  if (goal.level && ui.mode === 'CPU') ui.level = goal.level;
  go('vnos');
}

function editDayNote(date) {
  const id = `dan-${date}`, old = data.checks.find(c => c.id === id);
  form('Kako je šlo?', `<label>Opomba za Clauda<textarea name="note" data-focus maxlength="500" placeholder="Kaj je šlo, kaj ti je delalo težave">${esc(old?.note)}</textarea></label>`, f => {
    const note = f.get('note').trim();
    if (note) store.put('checks', { id, created: old?.created ?? Date.now(), date, done: true, note });
    else if (old) store.remove('checks', id);
  });
}

function openAnalysis(id) {
  const a = coach.analyses.find(x => x.id === id);
  if (!seen(id)) { ui.seen = [...(ui.seen ?? []), id]; keep(); coachBadge(); render(); }
  open('Analiza', `<article class="body"><h3>${esc(a.title)}</h3><p class="hint">${esc(nice(a.date))}</p><p class="lead">${rich(a.summary)}</p>
    ${a.sections.map(s => `<h4>${esc(s.title)}</h4>${s.text ? `<p>${rich(s.text)}</p>` : ''}${s.items?.length ? `<ul>${s.items.map(i => `<li>${rich(i)}</li>`).join('')}</ul>` : ''}`).join('')}</article>`, true);
}

/* ---------- Dnevnik ---------- */
function viewLog() {
  const days = Map.groupBy ? Map.groupBy([...data.matches].sort(byTime).reverse(), m => m.date)
    : [...data.matches].sort(byTime).reverse().reduce((g, m) => g.set(m.date, [...(g.get(m.date) ?? []), m]), new Map());
  return `<header class="head"><div class="wrap"><h1>Dnevnik</h1></div></header><div class="wrap">
  ${days.size ? '' : '<p class="hint">Dnevnik je še prazen. Prvi dvoboj dodaš na zavihku Vnos.</p>'}
  ${[...days].map(([d, ms]) => `<h2 class="day">${esc(dayName(d))}<small>${score(tally(ms))}</small></h2>${ms.map(m => {
    const r = resultText(m), cls = !known(m) ? '' : m.wins >= m.losses ? 'w' : 'l';
    return `<button class="item" data-act="edit" data-id="${esc(m.id)}"><span class="r ${cls}${r.length > 3 ? ' txt' : ''}">${esc(r)}</span><span><strong>${who(m.fighter)}</strong> proti ${m.opponent ? who(m.opponent) : 'neznanemu'}<small>${esc(m.mode)}${m.level ? ` ${m.level}` : ''}${m.note ? `. ${esc(m.note)}` : ''}</small></span></button>`;
  }).join('')}`).join('')}</div>`;
}

const RESULTS = [['3-0', 'Zmaga 3–0'], ['3-1', 'Zmaga 3–1'], ['3-2', 'Zmaga 3–2'], ['w', 'Zmaga, brez izida'],
  ['2-3', 'Poraz 2–3'], ['1-3', 'Poraz 1–3'], ['0-3', 'Poraz 0–3'], ['l', 'Poraz, brez izida'], ['?', 'Izid ni zapisan']];
const resultKey = m => !known(m) ? '?' : m.wins + m.losses !== 1 ? 'same' : m.stocksFor !== null ? `${m.stocksFor}-${m.stocksAgainst}` : m.wins ? 'w' : 'l';
const fighterOptions = (value, empty) => options([...(empty ? [['', empty]] : []), ...[...FIGHTERS].sort((a, b) => a.name.localeCompare(b.name)).map(f => [f.name, f.name])], value ?? '');

function editMatch(m, writeNote) {
  const key = resultKey(m);
  form('Uredi dvoboj', `
    <label>Izid<select name="result">${options([...(key === 'same' ? [['same', `${plural(m.wins, WINS)}, ${plural(m.losses, LOSSES)}`]] : []), ...RESULTS], key)}</select></label>
    <label>Opomba<textarea name="note" data-focus="${writeNote ? '' : 'desktop'}" maxlength="500" placeholder="Kaj je delovalo, kaj ne">${esc(m.note)}</textarea></label>
    <div class="two"><label>Moj lik<select name="fighter">${fighterOptions(m.fighter)}</select></label>
    <label>Nasprotnik<select name="opponent">${fighterOptions(m.opponent, UNKNOWN)}</select></label></div>
    <div class="two"><label>Način<select name="mode">${options(MODES.map(x => [x, x]), m.mode)}</select></label>
    <label>Nivo<input name="level" type="number" inputmode="numeric" min="1" max="50" value="${m.level ?? ''}"></label></div>
    <label>Datum<input name="date" type="date" required value="${esc(m.date)}"></label>`,
  f => {
    const r = f.get('result'), s = /^(\d)-(\d)$/.exec(r);
    const res = r === 'same' ? {} : {
      wins: r === '?' ? null : +(r === 'w' || (s && s[1] > s[2])), losses: r === '?' ? null : +(r === 'l' || (s && s[1] < s[2])),
      stocksFor: s ? +s[1] : null, stocksAgainst: s ? +s[2] : null,
    };
    const mode = f.get('mode');
    const level = ['CPU', 'Amiibo'].includes(mode) ? +f.get('level') || null : null;
    if (mode === 'CPU' && level > 9) return 'Nivo CPU je od 1 do 9.';
    store.put('matches', { ...m, ...res, mode, level, note: f.get('note').trim(), fighter: f.get('fighter'), opponent: f.get('opponent') || null, date: f.get('date') });
  }, () => store.remove('matches', m.id), 'dvoboj');
}

/* ---------- Classic Mode ---------- */
const dec = n => n === null ? '?' : n.toFixed(1).replace('.', ',');

function viewClassic() {
  const list = [...data.classics].sort(byTime).reverse();
  return `<header class="head"><div class="wrap"><h1>Classic Mode</h1></div></header><div class="wrap">
  <button class="act main" data-act="classic" style="margin-bottom:20px">Dodaj igro</button>
  ${list.length ? '' : '<p class="hint">Tu bodo tvoje igre v Classic Modu, s težavnostjo in porazi.</p>'}
  ${list.map(c => `<button class="item" data-act="classic" data-id="${esc(c.id)}"><span class="r ${c.finished ? 'w' : 'l'}">${dec(c.difficulty)}</span><span><strong>${who(c.fighter)}</strong>, ${c.finished ? 'končano' : 'ni končano'}, ${c.losses === null ? 'porazi niso zapisani' : c.losses ? plural(c.losses, LOSSES) : 'brez poraza'}<small>${esc(dayName(c.date))}${c.note ? `. ${esc(c.note)}` : ''}</small></span></button>`).join('')}</div>`;
}

function editClassic(c, goal) {
  const isNew = !c;
  c ??= { id: newId(), created: 0, date: today(), fighter: goal?.fighter ?? (ui.fighter || 'Mario'), difficulty: goal?.difficulty ?? 2, finished: true, losses: null, note: '' };
  form(isNew ? 'Nova igra' : 'Uredi igro', `
    <label>Lik<select name="fighter">${fighterOptions(c.fighter)}</select></label>
    <div class="two"><label>Začetna težavnost<input name="difficulty"${isNew ? ' data-focus' : ''} inputmode="decimal" required value="${dec(c.difficulty)}"></label>
    <label>Porazi na poti<input name="losses" type="number" inputmode="numeric" min="0" max="99" placeholder="0, če brez" value="${c.losses ?? ''}"></label></div>
    <label class="check"><input type="checkbox" name="finished"${c.finished ? ' checked' : ''}>Končano do konca</label>
    <label>Opomba<textarea name="note"${isNew ? '' : ' data-focus="desktop"'} maxlength="500">${esc(c.note)}</textarea></label>
    <label>Datum<input name="date" type="date" required value="${esc(c.date)}"></label>`,
  f => {
    const d = Number(f.get('difficulty').replace(',', '.'));
    if (!(d >= 0 && d <= 9.9)) return 'Težavnost naj bo med 0,0 in 9,9.';
    store.put('classics', { ...c, created: c.created || Date.now(), fighter: f.get('fighter'), difficulty: Math.round(d * 10) / 10,
      losses: f.get('losses') === '' ? null : +f.get('losses'), finished: f.has('finished'), note: f.get('note').trim(), date: f.get('date') });
  }, isNew ? null : () => store.remove('classics', c.id), 'igro');
}

/* ---------- Listi in obvestila ---------- */
// Kurzor gre takoj v polje, na telefonu se s tem odpre tipkovnica. iOS to dovoli samo neposredno ob dotiku.
// Pri urejanju starih vnosov (data-focus="desktop") bi tipkovnica prekrila obrazec, zato se tam odpre le na računalniku.
const desktop = matchMedia('(hover: hover) and (pointer: fine)');
function focusField() {
  const field = sheet.querySelector(desktop.matches ? '[data-focus]' : '[data-focus=""]');
  if (!field) return;
  field.focus();
  if (field.tagName === 'TEXTAREA') field.setSelectionRange(field.value.length, field.value.length);
  else field.select();
}

function open(title, body, tall) {
  sheet.className = tall ? 'tall' : '';
  sheet.innerHTML = `<div><header><h2>${esc(title)}</h2><button data-close>Zapri</button></header>${body}</div>`;
  hideToast();
  if (!sheet.open) sheet.showModal();
  focusField();
}

function form(title, fields, onSave, onDelete, what) {
  open(title, `<form class="body">${fields}<p class="hint" role="alert"></p><button class="act main">Shrani</button>${onDelete ? `<button type="button" class="act warn" data-del>Izbriši ${what}</button>` : ''}</form>`);
  const el = sheet.querySelector('form');
  el.onsubmit = e => {
    e.preventDefault();
    const problem = onSave(new FormData(el));
    if (problem) el.querySelector('[role=alert]').textContent = problem;
    else sheet.close();
  };
  const del = el.querySelector('[data-del]');
  if (del) del.onclick = () => {
    if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = 'Res izbrišem? Tapni še enkrat'; return; }
    onDelete(); sheet.close();
  };
}

function pick(side) {
  const mine = side === 'fighter', current = ui[side];
  const recent = [...new Set([...data.matches].sort(byTime).reverse().map(m => m[side]).filter(Boolean))].slice(0, 6);
  const btn = n => `<button data-name="${esc(n)}" aria-pressed="${n === current}">${icon(n)}<span>${esc(n)}</span></button>`;
  const grid = (title, names) => names.length ? `<h3>${title}</h3><div class="pick">${names.map(btn).join('')}</div>` : '';
  open(mine ? 'Moj lik' : 'Nasprotnik', `<div class="search"><input id="q" data-focus type="search" placeholder="Išči" aria-label="Išči lika" autocomplete="off" autocorrect="off" enterkeyhint="done"></div><div class="body" id="list"></div>`, true);
  const q = $('#q'), list = $('#list');
  const plain = s => s.normalize('NFD').replace(/[^a-z0-9]/gi, '').toLowerCase();
  const draw = () => {
    const s = plain(q.value);
    const hits = FIGHTERS.filter(f => plain(f.name).includes(s));
    list.innerHTML = s ? (grid('Zadetki', hits.map(f => f.name)) || '<p class="hint">Ni takega lika.</p>')
      : (mine ? '' : '<div class="pick"><button class="wide" data-name="">Brez nasprotnika</button></div>') + grid('Nedavni', recent)
        + grid('Vsi liki', FIGHTERS.filter(f => !f.dlc).map(f => f.name)) + grid('DLC', FIGHTERS.filter(f => f.dlc).map(f => f.name));
  };
  q.oninput = draw;
  list.onclick = e => {
    const b = e.target.closest('[data-name]');
    if (!b) return;
    ui[side] = b.dataset.name;
    keep(); sheet.close(); render();
  };
  draw();
}

// iOS ob odprti tipkovnici ne zmanjša strani, zato list dobi spodaj prostor, da ga tipkovnica ne prekrije.
globalThis.visualViewport?.addEventListener('resize', () => {
  const hidden = document.documentElement.clientHeight - visualViewport.height * visualViewport.scale;
  sheet.style.setProperty('--keyboard', `${hidden > 120 ? Math.round(hidden) : 0}px`);
});

sheet.addEventListener('click', e => { if (e.target === sheet || e.target.closest('[data-close]')) sheet.close(); });

let toastTimer;
const hideToast = () => { clearTimeout(toastTimer); toastBox.classList.remove('on'); };
function toast(text, actions = []) {
  toastBox.innerHTML = `<span>${esc(text)}</span>${actions.map((a, i) => `<button data-i="${i}">${esc(a[0])}</button>`).join('')}`;
  toastBox.onclick = e => { const b = e.target.closest('button'); if (b) { hideToast(); actions[b.dataset.i][1](); } };
  toastBox.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, actions.length ? 8000 : 4000);
}

/* ---------- Izris in dogodki ---------- */
const VIEWS = { vnos: viewEntry, trener: viewCoach, pregled: viewStats, dnevnik: viewLog, classic: viewClassic };

function render() {
  if (!loaded) return;
  const top = view.scrollTop, chips = view.querySelector('.chips')?.scrollLeft;
  view.innerHTML = VIEWS[ui.tab]();
  view.scrollTop = top;
  if (chips) view.querySelector('.chips')?.scrollTo(chips, 0);
  for (const b of document.querySelectorAll('#tabs button')) {
    if (b.dataset.tab === ui.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
}

$('#tabs').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  go(b.dataset.tab);
};
function go(tab) {
  ui.tab = tab;
  keep(); render(); view.scrollTop = 0;
  if (tab === 'pregled') loadCopy();
  if (tab === 'trener') loadCoach();
}

const ACTIONS = {
  pick: b => pick(b.dataset.who),
  mode: b => { ui.mode = b.dataset.v; keep(); render(); },
  level: b => { ui.level = +b.dataset.v; keep(); render(); },
  filter: b => { ui.filter = b.dataset.v; keep(); render(); },
  nohint: () => { ui.noHint = true; keep(); render(); },
  save: saveMatch,
  edit: b => editMatch(data.matches.find(m => m.id === b.dataset.id)),
  classic: b => editClassic(data.classics.find(c => c.id === b.dataset.id)),
  copy: async () => toast(await copy(summary()) ? 'Povzetek je kopiran. Prilepi ga v pogovor.' : 'Kopiranje ni uspelo.'),
  import: () => $('#file').click(),
  backup: editBackup,
  check: b => toggleTask(b.dataset.id),
  enter: b => enterTask(b.dataset.id),
  daynote: b => editDayNote(b.dataset.date),
  analysis: b => openAnalysis(b.dataset.id),
};
view.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b) ACTIONS[b.dataset.act](b);
});
// Izris ne sme zapreti dneva, ki je odprt.
view.addEventListener('toggle', e => {
  const { date } = e.target.dataset;
  if (e.target.open) openDays.add(date); else openDays.delete(date);
}, true);
view.addEventListener('change', async e => {
  if (e.target.id !== 'file' || !e.target.files[0]) return;
  try {
    const r = await store.importAll(JSON.parse(await e.target.files[0].text()));
    toast(`Uvoženo. Dvoboji: ${r.matches}, Classic Mode: ${r.classics}.`);
  } catch (err) {
    toast(err instanceof SyntaxError ? 'Datoteka ni veljaven JSON.' : err.message);
  }
});

// Brez slik (niso del repozitorija) se namesto borca pokaže njegova številka, ikone pa se skrijejo.
view.addEventListener('error', e => {
  if (e.target.tagName !== 'IMG') return;
  e.target.replaceWith(Object.assign(document.createElement('i'), { textContent: e.target.dataset.num, ariaHidden: 'true' }));
}, true);
Object.assign(new Image(), { onerror: () => document.documentElement.classList.add('noicons'), src: 'icons/stock.webp' });

if (!VIEWS[ui.tab]) ui.tab = 'vnos';
openStore(
  d => {
    data = d; loaded = true;
    ui.fighter ||= [...d.matches].sort(byTime).at(-1)?.fighter ?? '';
    render();
  },
  s => { const changed = s.online !== status.online || s.waiting !== status.waiting; status = s; if (changed) render(); },
  toast,
).then(s => { store = s; coach = s.savedCoach?.() ?? null; render(); loadCopy(); loadCoach(); }, err => { view.innerHTML = `<p class="loading">${esc(err.message)}</p>`; });

document.addEventListener('visibilitychange', () => document.hidden || loadCoach());
if (!globalThis.claude && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
