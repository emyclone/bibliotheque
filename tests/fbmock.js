// Faux Firebase pour les tests : base en mémoire, un utilisateur fictif, écouteurs synchrones.
const store = new Map();          // chemin complet -> données
const listeners = new Set();      // { kind, path, filter, cb }
let idn = 0, user = null;
const authCbs = [];
const clone = o => o === undefined ? undefined : JSON.parse(JSON.stringify(o));

function snapDoc(path) {
  const d = store.get(path);
  return { id: path.split('/').pop(), ref: { path }, exists: () => d !== undefined, data: () => clone(d) };
}
function children(path) {
  const depth = path.split('/').length + 1;
  return [...store.keys()].filter(k => k.startsWith(path + '/') && k.split('/').length === depth).sort();
}
const meta = { fromCache: false, hasPendingWrites: false };
function emit(l) {
  if (l.kind === 'doc') l.cb({ ...snapDoc(l.path), metadata: meta });
  else {
    let docs = children(l.path).map(snapDoc);
    if (l.filter) docs = docs.filter(d => { const v = d.data()?.[l.filter.f]; return l.filter.op === 'array-contains' ? Array.isArray(v) && v.includes(l.filter.v) : v === l.filter.v; });
    l.cb({ docs, size: docs.length, empty: !docs.length, metadata: meta, forEach: f => docs.forEach(f) });
  }
}
let pending = false;
function fire() { pending = false; for (const l of [...listeners]) emit(l); }
function soon() { if (!pending) { pending = true; queueMicrotask(fire); } }

window.__db = store;
window.__fire = fire;
window.__writes = [];

export const initializeApp = () => ({});
export const getAuth = () => ({ get currentUser() { return user; } });
export class GoogleAuthProvider { setCustomParameters() {} }
export async function signInWithPopup() { user = { uid: 'u1', email: 'test@example.com', displayName: 'Test' }; authCbs.forEach(c => c(user)); return { user }; }
export const signInWithRedirect = signInWithPopup;
export const getRedirectResult = async () => null;
export function onAuthStateChanged(a, cb) { authCbs.push(cb); setTimeout(() => cb(user), 0); return () => {}; }
export async function signOut() { user = null; authCbs.forEach(c => c(null)); }
export const initializeFirestore = () => ({});
export const persistentLocalCache = () => ({});
export const persistentMultipleTabManager = () => ({});

const join = parts => parts.flatMap(p => typeof p === 'string' ? p.split('/') : [p.path]).join('/');
export function collection(fs, ...parts) { return { type: 'col', path: join(parts) }; }
export function doc(base, ...parts) {
  const p = base && base.path !== undefined ? join([base.path, ...parts]) : join(parts);
  if (base && base.type === 'col' && !parts.length) return { type: 'doc', path: base.path + '/auto' + (++idn), id: 'auto' + idn };
  return { type: 'doc', path: p, id: p.split('/').pop() };
}
export const where = (f, op, v) => ({ f, op, v });
export const query = (c, filter) => ({ ...c, filter });
export function onSnapshot(ref, a, b) {
  const cb = typeof a === 'function' ? a : b;
  const l = { kind: ref.type === 'doc' ? 'doc' : 'col', path: ref.path, filter: ref.filter, cb };
  listeners.add(l); setTimeout(() => emit(l), 0);
  return () => listeners.delete(l);
}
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
  if (kind === 'delete') store.delete(path);
  else if (kind === 'update') { if (!store.has(path)) throw Object.assign(new Error('not-found'), { code: 'not-found' }); store.set(path, applyFields(store.get(path), data)); }
  else store.set(path, opt?.merge ? applyFields(store.get(path), data) : applyFields(null, data));
  soon();
}
export async function setDoc(ref, data, opt) { write('set', ref.path, data, opt); }
export async function updateDoc(ref, data) { write('update', ref.path, data); }
export async function deleteDoc(ref) { write('delete', ref.path); }
export async function addDoc(col, data) { const id = 'id' + (++idn); write('set', col.path + '/' + id, data); return { id, path: col.path + '/' + id }; }
export function writeBatch() {
  const ops = [];
  return {
    set(r, d, o) { ops.push(['set', r.path, d, o]); return this; },
    update(r, d) { ops.push(['update', r.path, d]); return this; },
    delete(r) { ops.push(['delete', r.path]); return this; },
    async commit() { for (const o of ops) write(...o); }
  };
}
