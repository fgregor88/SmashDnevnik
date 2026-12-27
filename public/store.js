// Ena vmesna plast, dve shrambi: SQLite na strežniku (NAS) ali shramba predogleda na claude.ai.
const EMPTY = { matches: [], classics: [], checks: [] };
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* zasebni način */ } };

// crypto.randomUUID prek navadnega HTTP ne obstaja, getRandomValues pa.
export const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');

const upsert = (list, rec) => [...list.filter(x => x.id !== rec.id), rec];

export async function openStore(onChange, onStatus, onError) {
  return globalThis.claude?.use
    ? previewStore(onChange, onStatus, onError)
    : serverStore(onChange, onStatus, onError);
}

function serverStore(onChange, onStatus, onError) {
  let state = { ...EMPTY, ...read('smash-state', EMPTY) };
  let outbox = read('smash-outbox', []);
  let busy = false, version = 0;

  const show = () => { write('smash-state', state); onChange(state); };
  const online = ok => onStatus({ online: ok, waiting: outbox.length });

  async function sync() {
    if (busy) return;
    busy = true;
    try {
      while (outbox.length) {
        const op = outbox[0];
        const res = await fetch(`api/${op.kind}/${op.id}`, op.rec
          ? { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(op.rec) }
          : { method: 'DELETE' });
        // Napaka strežnika ali posrednika: vnos ostane v vrsti in gre znova pozneje.
        if (!res.ok && res.status !== 400) throw new Error(res.status);
        if (res.status === 400) onError((await res.json().catch(() => ({}))).error ?? 'Strežnik vnosa ni sprejel.');
        outbox = outbox.slice(1);
        write('smash-outbox', outbox);
      }
      const before = version;
      const res = await fetch('api/state', { cache: 'no-store' });
      if (!res.ok) throw new Error(res.status);
      const fresh = await res.json();
      if (before === version) { state = { ...EMPTY, ...fresh }; show(); }
      online(true);
    } catch {
      online(false);
    } finally {
      busy = false;
      if (outbox.length && navigator.onLine) setTimeout(sync, 5000);
    }
  }

  function change(kind, id, rec) {
    version++;
    state = { ...state, [kind]: rec ? upsert(state[kind], rec) : state[kind].filter(x => x.id !== id) };
    outbox = [...outbox, { kind, id, rec }];
    write('smash-outbox', outbox);
    show();
    sync();
  }

  onChange(state);
  sync();
  addEventListener('online', sync);
  document.addEventListener('visibilitychange', () => document.hidden || sync());

  return {
    preview: false,
    put: (kind, rec) => change(kind, rec.id, rec),
    remove: (kind, id) => change(kind, id, null),
    /** Plan in analize, ki jih napiše Claude. Brez povezave velja zadnja shranjena različica. */
    savedCoach: () => read('smash-trener', null),
    async coach() {
      const res = await fetch('api/trener?zdaj', { cache: 'no-store' });
      if (!res.ok) throw new Error(res.status);
      const body = await res.json();
      write('smash-trener', body);
      return body;
    },
    async backup(method = 'GET', data) {
      const res = await fetch('api/backup', { method, headers: { 'content-type': 'application/json' }, body: data && JSON.stringify(data) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Strežnik ni odgovoril.');
      return body;
    },
    async importAll(data) {
      const res = await fetch('api/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Uvoz ni uspel.');
      await sync();
      return body;
    },
  };
}

async function previewStore(onChange, onStatus, onError) {
  const db = await globalThis.claude.use('db');
  if (!db) throw new Error('Shramba predogleda ni na voljo. Odpri stran, ko si prijavljen v claude.ai.');
  let state = EMPTY;
  for (const kind of ['matches', 'classics']) {
    db.collection(kind).onSnapshot(snap => {
      state = { ...state, [kind]: snap.docs.map(d => ({ ...d.data(), id: d.id })) };
      onChange(state);
      onStatus({ online: true, waiting: 0 });
    }, () => onError('Podatkov ni bilo mogoče prebrati.'));
  }
  const attempt = p => p.catch(() => onError('Ni shranjeno. Preveri povezavo in poskusi znova.'));
  return {
    preview: true,
    put(kind, rec) {
      state = { ...state, [kind]: upsert(state[kind], rec) };
      onChange(state);
      attempt(db.doc(`${kind}/${rec.id}`).set(rec));
    },
    remove(kind, id) {
      state = { ...state, [kind]: state[kind].filter(x => x.id !== id) };
      onChange(state);
      attempt(db.doc(`${kind}/${id}`).delete());
    },
  };
}
