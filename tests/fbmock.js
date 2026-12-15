// Faux Firebase pour les tests, sans réseau.
// - « serveur » : window.__db (Map chemin -> données), gardé dans localStorage entre deux rechargements
// - « copie locale » de l'appareil (comme le cache persistant de Firestore), gardée aussi
// - window.__reads : lectures facturées (documents envoyés par le serveur à un écouteur), comme le vrai Firebase
const LS = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const store = new Map(Object.entries(LS('__srv', {})));
const cache = new Map(Object.entries(LS('__cache', {})));
let reads = LS('__reads', 0);
const listeners = new Set();
let idn = LS('__idn', 0), user = null;
const authCbs = [];
const clone = o => o === undefined ? undefined : JSON.parse(JSON.stringify(o));
const persist = () => { try { localStorage.setItem('__srv', JSON.stringify(Object.fromEntries(store))); localStorage.setItem('__cache', JSON.stringify(Object.fromEntries(cache))); localStorage.setItem('__reads', JSON.stringify(reads)); localStorage.setItem('__idn', JSON.stringify(idn)); } catch {} };

const mkDoc = (path, d) => ({ id: path.split('/').pop(), ref: { path }, exists: () => d !== undefined, data: () => clone(d) });
const children = (src, path) => { const depth = path.split('/').length + 1; return [...src.keys()].filter(k => k.startsWith(path + '/') && k.split('/').length === depth).sort(); };
const matches = (l, d) => {
  if (!l.filter) return true;
  const v = d?.[l.filter.f];
  if (l.filter.op === 'array-contains') return Array.isArray(v) && v.includes(l.filter.v);
  if (l.filter.op === '>') return typeof v === 'number' && v > l.filter.v;
  return v === l.filter.v;
};
function emit(l, fromCache) {
  const src = fromCache ? cache : store;
  const meta = { fromCache, hasPendingWrites: false };
  if (l.kind === 'doc') {
    const d = src.get(l.path), key = JSON.stringify(d ?? null);
    if (!fromCache && l.last !== key) { if (d !== undefined) reads++; }
    if (!fromCache) { l.last = key; if (d !== undefined) cache.set(l.path, clone(d)); }
    l.cb({ ...mkDoc(l.path, src.get(l.path)), metadata: meta }); return;
  }
  const docs = children(src, l.path).filter(p => matches(l, src.get(p))).map(p => mkDoc(p, src.get(p)));
  const now = new Map(docs.map(d => [d.ref.path, JSON.stringify(d.data())]));
  const prev = l.seen || new Map(), changes = [];
  for (const d of docs) { const was = prev.get(d.ref.path); if (was === undefined) changes.push({ type: 'added', doc: d }); else if (was !== now.get(d.ref.path)) changes.push({ type: 'modified', doc: d }); }
  for (const [p] of prev) if (!now.has(p)) changes.push({ type: 'removed', doc: mkDoc(p, undefined) });
  if (!fromCache) {
    // le serveur facture chaque document qu'il envoie à cet écouteur : tous au premier envoi (même s'ils sont déjà
    // dans la copie locale : reconnexion après une longue absence), puis seulement ceux qui changent
    const srvPrev = l.srvSeen || new Map();
    for (const d of docs) if (srvPrev.get(d.ref.path) !== now.get(d.ref.path)) reads++;
    l.srvSeen = now;
    for (const d of docs) cache.set(d.ref.path, d.data());
    for (const c of changes) if (c.type === 'removed') cache.delete(c.doc.ref.path);
  }
  l.seen = now;
  l.cb({ docs, size: docs.length, empty: !docs.length, metadata: meta, forEach: f => docs.forEach(f), docChanges: () => changes });
}
let pending = false;
function fire() { pending = false; for (const l of [...listeners]) emit(l, false); persist(); }
function soon() { if (!pending) { pending = true; queueMicrotask(fire); } }

window.__db = store;
window.__cache = cache;
window.__fire = fire;
window.__reads = () => reads;
window.__resetReads = () => { reads = 0; persist(); };
window.__writes = [];

export const initializeApp = () => ({});
export const getAuth = () => ({ get currentUser() { return user; } });
export class GoogleAuthProvider { setCustomParameters() {} }
export async function signInWithPopup() { user = { uid: 'u1', email: 'test@example.com', displayName: 'Test' }; localStorage.setItem('__user', '1'); authCbs.forEach(c => c(user)); return { user }; }
export const signInWithRedirect = signInWithPopup;
export const getRedirectResult = async () => null;
// session gardée entre deux rechargements, comme le vrai Firebase (sauf si le test le refuse)
export function onAuthStateChanged(a, cb) { authCbs.push(cb); if (localStorage.getItem('__user') && !window.__noAutoLogin) user = { uid: 'u1', email: 'test@example.com', displayName: 'Test' }; setTimeout(() => cb(user), 0); return () => {}; }
export async function signOut() { user = null; localStorage.removeItem('__user'); authCbs.forEach(c => c(null)); }
export const initializeFirestore = () => ({});
export const persistentLocalCache = () => ({});
export const persistentMultipleTabManager = () => ({});

const join = parts => parts.flatMap(p => typeof p === 'string' ? p.split('/') : [p.path]).join('/');
export function collection(fs, ...parts) { return { type: 'col', path: join(parts) }; }
export function doc(base, ...parts) {
  const p = base && base.path !== undefined ? join([base.path, ...parts]) : join(parts);
  if (base && base.type === 'col' && !parts.length) { idn++; return { type: 'doc', path: base.path + '/auto' + idn, id: 'auto' + idn }; }
  return { type: 'doc', path: p, id: p.split('/').pop() };
}
export const where = (f, op, v) => ({ f, op, v });
export const query = (c, filter) => ({ ...c, filter });
export function onSnapshot(ref, a, b) {
  const cb = typeof a === 'function' ? a : b;
  const l = { kind: ref.type === 'doc' ? 'doc' : 'col', path: ref.path, filter: ref.filter, cb };
  listeners.add(l);
  // comme le vrai Firebase : d'abord la copie locale (gratuite), puis le serveur
  setTimeout(() => { if (!listeners.has(l)) return; emit(l, true); setTimeout(() => { if (listeners.has(l)) { emit(l, false); persist(); } }, 0); }, 0);
  return () => listeners.delete(l);
}
export async function getDoc(ref) { const d = store.get(ref.path); if (d !== undefined) reads++; persist(); return mkDoc(ref.path, d); }
export async function getDocsFromCache(ref) { const docs = children(cache, ref.path).map(p => mkDoc(p, cache.get(p))); return { docs, size: docs.length, empty: !docs.length, forEach: f => docs.forEach(f) }; }
const AU = Symbol('au'), AR = Symbol('ar');
export const arrayUnion = (...v) => ({ [AU]: v });
export const arrayRemove = (...v) => ({ [AR]: v });
function applyFields(cur, data) {
  const out = { ...(cur || {}) };
  for (const [k, v] of Object.entries(data)) {
    if (v && v[AU]) out[k] = [...new Set([...(out[k] || []), ...v[AU]])];
    else if (v && v[AR]) out[k] = (out[k] || []).filter(x => !v[AR].includes(x));
    else out[k] = clone(v);
  }
  return out;
}
function write(kind, path, data, opt) {
  window.__writes.push({ kind, path, data: kind === 'delete' ? null : clone(data) });
  if (kind === 'delete') { store.delete(path); cache.delete(path); }
  else if (kind === 'update') { if (!store.has(path)) throw Object.assign(new Error('not-found'), { code: 'not-found' }); store.set(path, applyFields(store.get(path), data)); cache.set(path, clone(store.get(path))); }
  else { store.set(path, opt?.merge ? applyFields(store.get(path), data) : applyFields(null, data)); cache.set(path, clone(store.get(path))); }
  soon();
}
export async function setDoc(ref, data, opt) { write('set', ref.path, data, opt); }
export async function updateDoc(ref, data) { write('update', ref.path, data); }
export async function deleteDoc(ref) { write('delete', ref.path); }
export async function addDoc(col, data) { idn++; const id = 'id' + idn; write('set', col.path + '/' + id, data); return { id, path: col.path + '/' + id }; }
export function writeBatch() {
  const ops = [];
  return {
    set(r, d, o) { ops.push(['set', r.path, d, o]); return this; },
    update(r, d) { ops.push(['update', r.path, d]); return this; },
    delete(r) { ops.push(['delete', r.path]); return this; },
    async commit() { for (const o of ops) write(...o); }
  };
}
