// Ma bibliothèque — application autonome (GitHub Pages + Firebase)
import { firebaseConfig } from './firebase-config.js';
import {
  initializeApp, getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  onAuthStateChanged, signOut, initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, query, where, onSnapshot, setDoc, addDoc, deleteDoc, updateDoc, writeBatch, arrayUnion, arrayRemove
} from './firebase.js';

/* ================= outils ================= */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const normRaw = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// mémorisé : les mêmes noms de série reviennent des milliers de fois par affichage
const normMemo = new Map();
const norm = s => { const k = String(s ?? ''); let v = normMemo.get(k); if (v === undefined) { if (normMemo.size > 50000) normMemo.clear(); v = normRaw(k); normMemo.set(k, v); } return v; };
const EURO = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }); // créé une seule fois (toLocaleString le recrée à chaque appel)
const euro = n => (typeof n === 'number' && isFinite(n)) ? EURO.format(n) : '';
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : null; };
// formats habituels (pas des éditions spéciales)
const STD_VERSIONS = new Set(['normale', 'broche', 'relie', 'poche']);
const isSpecial = v => !!v && !STD_VERSIONS.has(norm(v));
const DEFAULT_VERSIONS = ['Normale', 'Broché', 'Relié', 'Poche', 'Collector', 'Limité', 'Intégrale', 'Coffret'];
const RETRAITS = ['Perdu', 'Abîmé', 'Donné ou vendu', 'Autre'];
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
function sortieParts(s) { const m = String(s || '').match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/); return m ? { y: +m[1], m: m[2] ? +m[2] : null, d: m[3] ? +m[3] : null } : null; }
// vrai si la date est dans le futur (un mois sans jour = « ce mois-ci » compte comme à venir)
function isUpcoming(s) {
  const p = sortieParts(s); if (!p) return false;
  const t = new Date(), ty = t.getFullYear(), tm = t.getMonth() + 1, td = t.getDate();
  if (p.y !== ty) return p.y > ty;
  if (p.m === null) return false;
  if (p.m !== tm) return p.m > tm;
  return p.d === null || p.d > td;
}
const fmtSortie = s => { const p = sortieParts(s); return !p ? '' : p.d ? `${p.d} ${MOIS[p.m - 1]} ${p.y}` : p.m ? `${MOIS[p.m - 1]} ${p.y}` : String(p.y); };
const sortieKey = s => { const p = sortieParts(s); return p ? p.y * 10000 + (p.m || 12) * 100 + (p.d || 28) : 1e9; };
const frDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') ? s.split('-').reverse().join('/') : '';
const DEFAULT_TYPES = ['Manga', 'BD', 'Comics', 'Jeunesse', 'Roman', 'Jeu de rôle', 'Artbook'];
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
let toastT = null;
function toast(msg) { const t = $('#toast'); $('#toast-t').textContent = msg; t.hidden = !msg; clearTimeout(toastT); if (msg) toastT = setTimeout(() => { t.hidden = true; }, 7000); }
function show(id) { for (const s of ['#login', '#setup', '#app']) $(s).hidden = s !== id; }

/* ================= Firebase ================= */
if (!firebaseConfig || !firebaseConfig.apiKey || firebaseConfig.apiKey.startsWith('COLLE')) {
  show('#login');
  $('#login-btn').disabled = true;
  $('#login-err').textContent = 'Configuration manquante : colle tes identifiants Firebase dans le fichier firebase-config.js (voir le guide d’installation).';
  throw new Error('firebase-config manquant');
}
const fbApp = initializeApp(firebaseConfig);
const auth = getAuth(fbApp);
const fs = initializeFirestore(fbApp, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });

let me = null;            // utilisateur connecté
let cols = [];            // collections accessibles
let col = null;           // collection courante {id, ...}
let items = [];           // livres de la collection courante
let unsubItems = null, unsubCols = null, unsubCats = null;
let cats = new Map();      // listes de tomes par série (catalogue)
const fetching = new Set();
let filterType = 'Tous', search = '';
let lot = [];             // livres scannés en attente
let form = { mode: 'new', id: null, lid: null };

getRedirectResult(auth).catch(e => { $('#login-err').textContent = 'Connexion impossible : ' + (e.code || e.message); });

$('#login-btn').addEventListener('click', async () => {
  $('#login-err').textContent = '';
  const p = new GoogleAuthProvider();
  p.setCustomParameters({ prompt: 'select_account' });
  try { await signInWithPopup(auth, p); }
  catch (e) {
    if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') { try { await signInWithRedirect(auth, p); } catch (e2) { $('#login-err').textContent = 'Connexion impossible : ' + e2.code; } }
    else if (e.code === 'auth/unauthorized-domain') $('#login-err').textContent = 'Ce site n’est pas autorisé dans Firebase : ajoute son adresse dans Authentication → Paramètres → Domaines autorisés.';
    else if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') $('#login-err').textContent = 'Connexion impossible : ' + (e.code || e.message);
  }
});
for (const b of ['#setup-out', '#st-out']) $(b).addEventListener('click', () => { $('#settings').open && $('#settings').close(); signOut(auth); });

onAuthStateChanged(auth, user => {
  unsubCols && unsubCols(); unsubItems && unsubItems(); unsubCols = unsubItems = null;
  me = user; cols = []; col = null; items = [];
  if (!user) { show('#login'); return; }
  const mail = (user.email || '').toLowerCase();
  $('#setup-mail').textContent = mail;
  $('#me').textContent = 'Connecté : ' + mail;
  unsubCols = onSnapshot(query(collection(fs, 'collections'), where('members', 'array-contains', mail)), snap => {
    cols = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.nom || '').localeCompare(b.nom || '', 'fr'));
    if (!cols.length) { if (!snap.metadata.fromCache) show('#setup'); return; }
    const wanted = store.get('col-' + user.uid, null);
    const next = cols.find(c => c.id === (col?.id || wanted)) || cols[0];
    selectCollection(next);
  }, e => { show('#setup'); $('#setup-err').textContent = 'Accès refusé à la base (' + e.code + '). Vérifie les règles Firestore (voir le guide).'; });
});

function selectCollection(c) {
  const changed = !col || col.id !== c.id;
  col = c;
  if (changed) watchIcon(c.id);
  store.set('col-' + me.uid, c.id);
  show('#app');
  $('#col-name').textContent = c.nom || 'Ma bibliothèque';
  refreshIcon();
  if (!types().includes(filterType) && filterType !== 'Tous') filterType = 'Tous';
  renderTypes(); renderSettings();
  if (changed) {
    unsubItems && unsubItems(); unsubCats && unsubCats();
    cats = new Map();
    view = store.get('view-' + me.uid + '-' + c.id, {});
    applyTheme(view.theme || store.get('theme', 'auto'));
    unsubPrefs && unsubPrefs();
    unsubPrefs = onSnapshot(doc(fs, 'collections', c.id, 'prefs', me.uid), snap => {
      if (snap.metadata.hasPendingWrites) return;
      view = (snap.exists() ? snap.data()?.view : null) || {};
      applyTheme(view.theme);
      store.set('view-' + me.uid + '-' + c.id, view);
      render(); renderView();
    }, () => {});
    unsubCats = onSnapshot(collection(fs, 'collections', c.id, 'catalogue'), snap => {
      cats = new Map(snap.docs.map(d => [d.id, d.data()]));
      render();
    }, () => {});
    items = []; lot = store.get('lot-' + c.id, []);
    lot.forEach(e => { if (e.status === 'recherche') lookupLot(e); });
    renderLot(); render();
    unsubItems = onSnapshot(collection(fs, 'collections', c.id, 'items'), { includeMetadataChanges: true }, snap => {
      items = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      $('#net').hidden = !snap.metadata.hasPendingWrites && navigator.onLine;
      render(); refreshDuplicates();
    }, e => toast('Lecture de la collection impossible (' + e.code + ').'));
  }
}
window.addEventListener('online', () => { $('#net').hidden = true; });
window.addEventListener('offline', () => { $('#net').hidden = false; });

$('#setup-btn').addEventListener('click', async () => {
  const nom = $('#setup-name').value.trim() || 'Notre collection';
  $('#setup-btn').disabled = true;
  try { await addDoc(collection(fs, 'collections'), { nom, owner: me.uid, members: [me.email.toLowerCase()], types: DEFAULT_TYPES, cree: Date.now() }); }
  catch (e) { $('#setup-err').textContent = 'Création impossible (' + e.code + '). Vérifie les règles Firestore.'; }
  finally { $('#setup-btn').disabled = false; }
});

const types = () => (col?.types?.length ? col.types : DEFAULT_TYPES);
const versions = () => (col?.versions?.length ? col.versions : DEFAULT_VERSIONS);
const VIEW_OPTS = [
  ['Liste des séries', [['L_cover', 'Couvertures'], ['L_type', 'Type (Manga, BD…)'], ['L_who', 'Auteur et éditeur'], ['L_count', 'Nombre de tomes'], ['L_read', 'Progression de lecture'], ['L_value', 'Valeur de la série'], ['L_missing', 'Tomes manquants'], ['L_next', 'Prochaine sortie']]],
  ['Page d’une série', [['S_unowned', 'Tomes que je n’ai pas'], ['S_cover', 'Couvertures'], ['S_price', 'Prix'], ['S_title', 'Titres des tomes'], ['S_autres', 'Autres éditions existantes'], ['S_lu', 'Bouton « Lu »'], ['S_retired', 'Livres retirés (perdus, abîmés…)']]],
  ['En-tête', [['H_value', 'Valeur de la collection']]]
];
let view = {};
const V = k => view[k] !== false;   // tout est affiché par défaut
let unsubPrefs = null;
const active = () => items.filter(i => !i.retire);
const itemsRef = () => collection(fs, 'collections', col.id, 'items');

/* ================= regroupement ================= */
function mostCommon(arr) { const c = new Map(); let best = '', bn = 0; for (const a of arr) { if (!a) continue; const n = (c.get(a) || 0) + 1; c.set(a, n); if (n > bn) { bn = n; best = a; } } return best; }
// recalculé seulement quand les livres ou les listes de tomes changent (nouvel instantané Firestore)
let gCache = null;
function groups() {
  if (gCache && gCache.items === items && gCache.cats === cats) return gCache.out;
  const out = buildGroups();
  gCache = { items, cats, out };
  return out;
}
function buildGroups() {
  const m = new Map();
  for (const it of items) { const k = norm(it.serie) || '~'; if (!m.has(k)) m.set(k, { key: k, all: [] }); m.get(k).all.push(it); }
  const out = [];
  for (const g of m.values()) {
    g.items = g.all.filter(i => !i.retire);        // livres présents dans la collection
    g.retired = g.all.filter(i => i.retire);       // perdus, abîmés, donnés… (fiche gardée)
    g.serie = mostCommon(g.all.map(i => i.serie)) || 'Sans série';
    g.auteur = mostCommon(g.all.map(i => i.auteur));
    g.editeur = mostCommon(g.all.map(i => i.editeur));
    g.type = mostCommon(g.all.map(i => i.type)) || 'Autre';
    const t = new Map(), rt = new Map();
    for (const it of g.items) { const k = typeof it.tome === 'number' ? it.tome : null; if (!t.has(k)) t.set(k, []); t.get(k).push(it); }
    for (const it of g.retired) { const k = typeof it.tome === 'number' ? it.tome : null; if (!rt.has(k)) rt.set(k, []); rt.get(k).push(it); }
    g.tomes = t; g.rtomes = rt;
    g.readT = [...t.values()].filter(vs => vs.some(i => i.lu)).length;   // tomes lus (au moins une version)
    g.unread = t.size - g.readT;
    g.recent = Math.max(0, ...g.all.map(i => i.ajout || 0));
    const ints = [...t.keys()].filter(k => Number.isInteger(k) && k > 0);
    const max = ints.length ? Math.max(...ints) : 0;
    g.slug = slug(g.key);
    g.cat = cats.get(g.slug) || null;
    g.upcoming = (g.cat?.tomes || []).filter(x => !t.has(x.t) && isUpcoming(x.sortie)).sort((a, b) => sortieKey(a.sortie) - sortieKey(b.sortie));
    const catMax = Math.max(0, ...((g.cat?.tomes || []).map(x => x.t).filter(Number.isInteger)));
    g.total = Math.max(max, catMax);
    g.missing = []; for (let i = 1; i <= g.total; i++) if (!t.has(i)) g.missing.push(i);
    g.special = g.items.filter(i => isSpecial(i.version)).length;
    g.value = g.items.reduce((s, i) => s + (typeof i.prix === 'number' ? i.prix : 0), 0);
    g.next = max + 1;
    g.prix = num(mostCommon(g.items.filter(i => typeof i.prix === 'number' && !isSpecial(i.version)).map(i => String(i.prix))));
    out.push(g);
  }
  // séries ajoutées sans aucun tome possédé
  const have = new Set(out.map(g => g.slug));
  for (const [id, c] of cats) {
    if (!c.suivie || have.has(id)) continue;
    const ts = (c.tomes || []).filter(x => Number.isInteger(x.t));
    const total = Math.max(0, ...ts.map(x => x.t));
    out.push({ key: norm(c.serie), slug: id, serie: c.serie, auteur: c.auteur || '', editeur: c.editeur || '', type: c.type || 'Autre', items: [], all: [], retired: [], tomes: new Map(), rtomes: new Map(), cat: c, total,
      missing: Array.from({ length: total }, (_, i) => i + 1), special: 0, value: 0, next: total + 1, suivie: true, readT: 0, unread: 0, recent: c.maj || 0, upcoming: (c.tomes || []).filter(x => isUpcoming(x.sortie)).sort((a, b) => sortieKey(a.sortie) - sortieKey(b.sortie)),
      prix: num(mostCommon(ts.filter(x => typeof x.prix === 'number').map(x => String(x.prix)))) });
  }
  return out.sort((a, b) => a.serie.localeCompare(b.serie, 'fr', { sensitivity: 'base' }));
}
function slug(k) { return (String(k).replace(/ /g, '-').slice(0, 140)) || 'x'; }
const olCover = ean => ean && /^97[89]\d{10}$/.test(ean) ? `https://covers.openlibrary.org/b/isbn/${ean}-M.jpg?default=false` : '';
function isbn10(ean) {
  if (!/^978\d{10}$/.test(ean || '')) return '';
  const core = ean.slice(3, 12); let sum = 0;
  for (let i = 0; i < 9; i++) sum += (10 - i) * +core[i];
  const c = (11 - (sum % 11)) % 11;
  return core + (c === 10 ? 'X' : c);
}
// toutes les couvertures possibles pour CE code EAN précis (la plus fiable d'abord)
function eanCovers(ean) {
  if (!/^97[89]\d{10}$/.test(ean || '')) return [];
  const i10 = isbn10(ean);
  return [i10 ? `https://images-na.ssl-images-amazon.com/images/P/${i10}.01.LZZZZZZZ.jpg` : '', olCover(ean), `https://books.google.com/books/content?vid=ISBN${ean}&printsec=frontcover&img=1&zoom=1`];
}
// image de couverture avec solutions de repli successives
function coverHtml(srcs, label, cls = 'cv') {
  const list = [...new Set(srcs.filter(x => x && (/^https:\/\//.test(x) || /^data:image\//.test(x))))];
  if (!list.length) return `<div class="${cls} none" data-t="${esc(label)}"></div>`;
  return `<div class="${cls}" data-t="${esc(label)}"><img src="${esc(list[0])}" data-fb="${esc(list.slice(1).join('|'))}" alt="" loading="lazy" referrerpolicy="no-referrer"></div>`;
}
document.addEventListener('error', e => {
  const i = e.target; if (!(i instanceof HTMLImageElement) || !i.parentElement?.dataset?.t) return;
  const fb = (i.dataset.fb || '').split('|').filter(Boolean);
  if (fb.length) { i.dataset.fb = fb.slice(1).join('|'); i.src = fb[0]; }
  else { i.parentElement.classList.add('none'); i.remove(); }
}, true);
// Google renvoie parfois une petite image grise « pas de couverture » : on l'écarte
document.addEventListener('load', e => { const i = e.target; if (i instanceof HTMLImageElement && i.parentElement?.dataset?.t && i.naturalWidth > 0 && i.naturalWidth < 20) i.dispatchEvent(new Event('error')); }, true);
function itemCover(it, g) {
  const c = (g?.cat?.tomes || []).find(x => x.t === it.tome && x.ean && x.ean === it.ean);
  const photo = /^data:image\//.test(it.couv || '') ? it.couv : '';
  return [photo, ...eanCovers(it.ean), photo ? '' : it.couv, c?.couv];
}
function ranges(a) { const r = []; for (const n of a) { const l = r[r.length - 1]; if (l && n === l[1] + 1) l[1] = n; else r.push([n, n]); } return r; }
const rangeLabel = ([a, b]) => a === b ? 'T' + a : `T${a} à T${b}`;
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 3) return 99;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
// deux noms de série « presque identiques » (faute de frappe, espace, ponctuation, accent)
function similar(a, b) {
  const x = norm(a).replace(/ /g, ''), y = norm(b).replace(/ /g, '');
  if (!x || !y) return false;
  if (x === y) return true;
  if (Math.min(x.length, y.length) < 6) return false;
  if (x.slice(0, 3) !== y.slice(0, 3) || x.slice(-3) !== y.slice(-3)) return false; // évite « Dragon Ball » / « Dragon Ball Z »
  return lev(x, y) <= (Math.max(x.length, y.length) > 15 ? 2 : 1);
}
// ---- recherche tolérante : majuscules, accents, ponctuation, fautes de frappe, mots incomplets ----
const STOP = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'a', 'au', 'aux', 'et', 'en', 'un', 'une', 'of', 'the', 'and', 'to', 'tome', 't', 'vol', 'volume']);
function wordScore(qw, words) {
  let best = 0;
  for (const w of words) {
    if (w === qw) return 1;
    if (qw.length >= 2 && w.startsWith(qw)) { best = Math.max(best, 0.9); continue; }
    if (qw.length >= 4) {
      const d = lev(qw, w);
      if (d === 1) best = Math.max(best, 0.8);
      else if (d === 2 && qw.length >= 7) best = Math.max(best, 0.65);
      else if (w.length > qw.length && lev(qw, w.slice(0, qw.length)) <= 1) best = Math.max(best, 0.7); // début de mot avec une faute
    }
  }
  return best;
}
// 0 à 1 : à quel point « text » correspond à ce que l'utilisateur a tapé
function fuzzyScore(query, text) {
  const qws = norm(query).split(' ').filter(w => w && !STOP.has(w));
  if (!qws.length) return 0;
  const words = norm(text).split(' ').filter(Boolean);
  return qws.reduce((sum, w) => sum + wordScore(w, words), 0) / qws.length;
}
const knownSeries = () => [...new Set([...groups().map(g => g.serie), ...[...cats.values()].map(c => c.serie), ...store.get('known', [])].filter(Boolean))];
function rememberSeries(names) { const k = store.get('known', []); for (const n of names) if (n && !k.some(x => norm(x) === norm(n))) k.unshift(n); store.set('known', k.slice(0, 400)); }
function didYouMean(text) {
  let best = null, bs = 0;
  for (const n of knownSeries()) { if (norm(n) === norm(text)) return null; const sc = fuzzyScore(text, n); if (sc > bs) { bs = sc; best = n; } }
  return bs >= 0.7 ? best : null;
}
const findGroup = (serie, fuzzy = true) => {
  const k = norm(serie); if (!k) return null;
  const gs = groups();
  return gs.find(g => g.key === k) || (fuzzy ? gs.filter(g => similar(g.serie, serie)).sort((a, b) => b.items.length - a.items.length)[0] : null) || null;
};
let dupCache = null;
const dupBucket = n => { const x = norm(n).replace(/ /g, ''); return x.length < 6 ? 'court:' + x : x.slice(0, 3) + '|' + x.slice(-3); };
function duplicatePairs() {
  const all = groups(), ignList = store.get('ign-' + (col?.id || ''), []), ik = ignList.join('§');
  if (dupCache && dupCache.gs === all && dupCache.ik === ik) return dupCache.out;
  const gs = all.filter(g => g.all.length), ign = new Set(ignList), out = [];
  const buckets = new Map();
  for (const g of gs) { const k = dupBucket(g.serie); if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(g); }
  for (const bs of buckets.values()) for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
    const a = bs[i], b = bs[j], key = [a.key, b.key].sort().join('|');
    if (!ign.has(key) && similar(a.serie, b.serie)) { const [big, small] = a.items.length >= b.items.length ? [a, b] : [b, a]; out.push({ big, small, key }); }
  }
  dupCache = { gs: all, ik, out };
  return out;
}

/* ================= affichage collection ================= */
function renderTypes() {
  const present = new Set(items.map(i => i.type));
  const list = ['Tous', ...types(), ...[...present].filter(t => t && !types().includes(t))];
  $('#types').innerHTML = list.map(t => `<button type="button" class="chip" data-type="${esc(t)}" aria-pressed="${t === filterType}">${esc(t)}</button>`).join('');
  $('#f-type').innerHTML = [...new Set([...types(), ...present])].filter(Boolean).map(t => `<option>${esc(t)}</option>`).join('');
}
function verChip(it) {
  const v = it.version || 'Normale';
  const bits = [v, it.retire ? it.retire : (V('S_price') && view.cvsize !== 's' ? euro(it.prix) : '')].filter(Boolean);
  const tip = [v, euro(it.prix), it.retire, it.prete ? 'Prêté' + (it.pretA ? ' à ' + it.pretA : '') : '', it.lu ? 'Lu' : ''].filter(Boolean).join(' · ');
  return `<button type="button" class="vs${isSpecial(v) ? ' special' : ''}${it.retire ? ' ret' : ''}${it.prete ? ' loan' : ''}" data-id="${esc(it.id)}" title="${esc(tip + ' — ouvrir la fiche')}">${esc(bits.join(' '))}</button>`;
}
function render() {
  const gs = groups();
  $('#s-series').textContent = gs.length;
  const act = active();
  $('#s-val').parentElement.hidden = !V('H_value');
  $('#s-vols').textContent = act.length;
  $('#s-val').textContent = euro(act.reduce((s, i) => s + (typeof i.prix === 'number' ? i.prix : 0), 0)) || '0 €';
  $('#dl-version').innerHTML = [...new Set([...versions(), ...items.map(i => i.version).filter(Boolean)])].map(v => `<option value="${esc(v)}"></option>`).join('');
  renderLoans();
  $('#dl-series').innerHTML = gs.map(g => `<option value="${esc(g.serie)}"></option>`).join('');
  $('#dl-known').innerHTML = knownSeries().slice(0, 300).map(n => `<option value="${esc(n)}"></option>`).join('');
  $('#dl-editeur').innerHTML = [...new Set(items.map(i => i.editeur).filter(Boolean))].sort().map(e => `<option value="${esc(e)}"></option>`).join('');
  renderTypes();

  const shown = visibleGroups(gs);
  $('#sort').value = view.sort || 'az';
  $('#only-unread').setAttribute('aria-pressed', String(!!view.unread));
  $('#list-count').textContent = gs.length ? `${shown.length} série${shown.length > 1 ? 's' : ''}${shown.length !== gs.length ? ' sur ' + gs.length : ''}` : '';
  renderSerie();
  if (!gs.length) { $('#list').innerHTML = `<div class="empty"><h2>Ta collection est vide</h2><p>Scanne tes livres à la suite (scannette ou bouton « Scanner »), puis clique sur « Tout ajouter ».</p></div>`; return; }
  const dups = duplicatePairs();
  $('#dups').hidden = !dups.length || !!currentSlug();
  $('#dups-list').innerHTML = dups.map(d => `<div class="lrow" style="grid-template-columns:minmax(0,1fr) auto"><div><div class="t">« ${esc(d.small.serie)} » ressemble à « ${esc(d.big.serie)} »</div><div class="s">${d.small.items.length} livre${d.small.items.length > 1 ? 's' : ''} à déplacer dans « ${esc(d.big.serie)} » (${d.big.items.length} livre${d.big.items.length > 1 ? 's' : ''})</div></div>
    <div class="lbtn"><button class="btn main" type="button" data-merge="${esc(d.small.key)}" data-into="${esc(d.big.key)}">Fusionner</button><button class="btn ghost" type="button" data-ign="${esc(d.key)}">Ce sont 2 séries</button></div></div>`).join('');
  if (!shown.length) { $('#list').innerHTML = `<div class="empty"><p>Aucune série de ta collection ne correspond à « ${esc(search)} ».${$('#results').hidden ? ' Appuie sur Entrée pour chercher dans les bases de livres.' : ''}</p></div>`; return; }

  $('#list').classList.toggle('nocv', !V('L_cover'));
  setCvClass($('#list'));
  $('#list').innerHTML = shown.map(g => {
    const nb = [...g.tomes.keys()].filter(k => k !== null).length + (g.tomes.has(null) ? 1 : 0);
    const first = [...g.items].sort((a, b) => (a.tome ?? 1e9) - (b.tome ?? 1e9) || (isSpecial(a.version) ? 1 : 0) - (isSpecial(b.version) ? 1 : 0))[0] || { ean: g.cat?.tomes?.[0]?.ean, couv: '' };
    const tot = Math.max(g.total, nb) || nb;
    const pOwn = tot ? Math.round(100 * (nb - g.readT) / tot) : 0, pRead = tot ? Math.round(100 * g.readT / tot) : 0;
    const stats = [V('L_count') ? `<b>${nb}${g.cat?.tomes?.length && g.total ? ' / ' + g.total : ''}</b> tome${(g.total || nb) > 1 ? 's' : ''}` : '',
      V('L_read') && g.tomes.size ? (g.unread ? `${g.readT} lu${g.readT > 1 ? 's' : ''}` : '<span style="color:var(--ok);font-weight:700">✓ tout lu</span>') : '',
      V('L_count') && g.special ? `${g.special} spéciale${g.special > 1 ? 's' : ''}` : '',
      V('L_value') && g.value ? euro(g.value) : ''].filter(Boolean).join(' · ');
    const typeB = V('L_type') ? `<span class="type ${esc(g.type)}">${esc(g.type)}</span>` : '';
    const suivB = !g.items.length ? `<span class="type suiv">Suivie</span>` : '';
    return `<article class="serie"><a class="head" href="#serie-${esc(g.slug)}">
      ${V('L_cover') ? `<span class="cvw-l">${coverHtml(itemCover(first, g), g.serie.slice(0, 2), 'cv mini')}${typeB}${suivB}</span>` : ''}
      <div>${!V('L_cover') && (typeB || suivB) ? `<div class="sc-t">${typeB}${suivB}</div>` : ''}<h3>${esc(g.serie)}</h3>
      ${V('L_who') ? `<p class="who">${esc([g.auteur, g.editeur].filter(Boolean).join(' · ') || 'Auteur et éditeur à compléter')}</p>` : ''}
      ${(V('L_count') || V('L_read')) && tot ? `<div class="pbar" role="img" aria-label="${nb} tomes sur ${tot}, ${g.readT} lus"><i class="r" style="width:${pRead}%"></i><i style="width:${pOwn}%"></i></div>` : ''}
      ${stats ? `<p class="sc-m">${stats}</p>` : ''}
      ${V('L_missing') && g.missing.length ? `<p class="miss">Manque : ${(r => r.slice(0, 4).map(rangeLabel).join(', ') + (r.length > 4 ? '…' : ''))(ranges(g.missing))}</p>` : ''}
      ${V('L_next') && g.upcoming?.length ? `<p class="soonl">À paraître : T${esc(g.upcoming[0].t)} · ${esc(fmtSortie(g.upcoming[0].sortie))}${g.upcoming.length > 1 ? ` (+${g.upcoming.length - 1})` : ''}</p>` : ''}</div>
    </a></article>`;
  }).join('');
}

/* ================= statistiques ================= */
const pct = (a, b) => b ? Math.round(100 * a / b) : 0;
function hbars(rows, fmt = v => v) {
  const max = Math.max(1, ...rows.map(r => r.v));
  return `<div class="hb">${rows.map(r => `<div class="hb-r" title="${esc(r.l + ' : ' + fmt(r.v) + (r.tip ? ' · ' + r.tip : ''))}"><span class="hb-l">${esc(r.l)}</span><span class="hb-t"><i style="width:${Math.max(2, Math.round(100 * r.v / max))}%"></i></span><span class="hb-v">${esc(fmt(r.v))}</span></div>`).join('')}</div>`;
}
function countBy(list, key, val = () => 1) { const m = new Map(); for (const i of list) { const k = key(i) || '—'; m.set(k, (m.get(k) || 0) + val(i)); } return [...m.entries()].map(([l, v]) => ({ l, v })).sort((a, b) => b.v - a.v); }
function renderStats() {
  const gs = groups(), act = active();
  const value = act.reduce((s, i) => s + (typeof i.prix === 'number' ? i.prix : 0), 0);
  const tomesOwned = gs.reduce((s, g) => s + g.tomes.size, 0), tomesRead = gs.reduce((s, g) => s + g.readT, 0);
  const withCat = gs.filter(g => g.cat?.tomes?.length && g.items.length);
  const complete = withCat.filter(g => !g.missing.length);
  const known = withCat.reduce((s, g) => s + g.total, 0), ownedKnown = withCat.reduce((s, g) => s + [...g.tomes.keys()].filter(t => Number.isInteger(t) && t <= g.total).length, 0);
  const loans = act.filter(i => i.prete).length, specials = act.filter(i => isSpecial(i.version)).length;
  const now = new Date(), thisMonth = act.filter(i => { const d = new Date(i.ajout || 0); return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth(); }).length;
  const kpi = [
    [act.length, 'livres', thisMonth ? `+${thisMonth} ce mois-ci` : ''],
    [gs.length, 'séries', complete.length ? `${complete.length} complète${complete.length > 1 ? 's' : ''}` : ''],
    [euro(value) || '0 €', 'valeur', act.length ? `${euro(value / act.length)} en moyenne` : ''],
    [pct(tomesRead, tomesOwned) + ' %', 'des tomes lus', `${tomesOwned - tomesRead} à lire`],
    [withCat.length ? pct(ownedKnown, known) + ' %' : '—', 'des tomes connus possédés', withCat.length ? `${ownedKnown} sur ${known}` : 'listes des tomes à charger'],
    [specials, 'éditions spéciales', loans ? `${loans} prêté${loans > 1 ? 's' : ''}` : '']
  ];
  $('#stp-kpi').innerHTML = kpi.map(([v, l, sub]) => `<div class="kpi"><b>${esc(v)}</b><span>${esc(l)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`).join('');

  // lecture
  $('#stp-read').innerHTML = tomesOwned ? `<div class="rbar" role="img" aria-label="${tomesRead} tomes lus sur ${tomesOwned}"><i class="r" style="width:${pct(tomesRead, tomesOwned)}%" title="${tomesRead} lus"></i><i style="width:${100 - pct(tomesRead, tomesOwned)}%" title="${tomesOwned - tomesRead} à lire"></i></div>
    <p class="rleg"><span><i class="dot r"></i>${tomesRead} lu${tomesRead > 1 ? 's' : ''}</span><span><i class="dot"></i>${tomesOwned - tomesRead} à lire</span></p>
    ${hbars(gs.filter(g => g.unread).sort((a, b) => b.unread - a.unread).slice(0, 5).map(g => ({ l: g.serie, v: g.unread })), v => v + ' à lire')}` : '<p class="muted">Pas encore de tomes.</p>';

  // ajouts des 12 derniers mois
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1); return { y: d.getFullYear(), m: d.getMonth(), n: 0, v: 0 }; });
  for (const i of act) { if (!i.ajout) continue; const d = new Date(i.ajout); const b = months.find(x => x.y === d.getFullYear() && x.m === d.getMonth()); if (b) { b.n++; b.v += typeof i.prix === 'number' ? i.prix : 0; } }
  const mmax = Math.max(1, ...months.map(x => x.n));
  $('#stp-months').innerHTML = `<div class="cols">${months.map(x => `<div class="col" title="${esc(MOIS[x.m] + ' ' + x.y + ' : ' + x.n + ' livre' + (x.n > 1 ? 's' : '') + (x.v ? ' · ' + euro(x.v) : ''))}"><span class="col-v">${x.n || ''}</span><span class="col-b"><i style="height:${x.n ? Math.max(4, Math.round(100 * x.n / mmax)) : 0}%"></i></span><span class="col-l">${['jan', 'fév', 'mar', 'avr', 'mai', 'jun', 'jul', 'aoû', 'sep', 'oct', 'nov', 'déc'][x.m]}</span></div>`).join('')}</div>`;

  $('#stp-types').innerHTML = hbars(countBy(act, i => i.type).slice(0, 8), v => v + ' livre' + (v > 1 ? 's' : ''));
  $('#stp-pubs').innerHTML = hbars(countBy(act, i => i.editeur).slice(0, 8), v => v + ' livre' + (v > 1 ? 's' : ''));
  $('#stp-vers').innerHTML = hbars(countBy(act, i => i.version || 'Normale').slice(0, 8), v => v + ' livre' + (v > 1 ? 's' : ''));
  $('#stp-big').innerHTML = hbars([...gs].sort((a, b) => b.tomes.size - a.tomes.size).filter(g => g.tomes.size).slice(0, 6).map(g => ({ l: g.serie, v: g.tomes.size, tip: euro(g.value) })), v => v + ' tome' + (v > 1 ? 's' : ''));

  // records
  const priciest = act.filter(i => typeof i.prix === 'number').sort((a, b) => b.prix - a.prix)[0];
  const first = act.filter(i => i.ajout).sort((a, b) => a.ajout - b.ajout)[0];
  const best = [...months].sort((a, b) => b.n - a.n)[0];
  const richest = [...gs].sort((a, b) => b.value - a.value)[0];
  const authors = countBy(act, i => (i.auteur || '').split(',')[0].trim()).filter(x => x.l !== '—')[0];
  const rec = [
    priciest && ['Livre le plus cher', `${priciest.serie}${typeof priciest.tome === 'number' ? ' T' + priciest.tome : ''} · ${priciest.version || 'Normale'}`, euro(priciest.prix)],
    richest?.value && ['Série la plus chère', richest.serie, euro(richest.value)],
    authors && ['Auteur le plus présent', authors.l, authors.v + ' livre' + (authors.v > 1 ? 's' : '')],
    best?.n && ['Meilleur mois (12 derniers)', MOIS[best.m] + ' ' + best.y, best.n + ' livre' + (best.n > 1 ? 's' : '')],
    first && ['Premier livre enregistré', `${first.serie}${typeof first.tome === 'number' ? ' T' + first.tome : ''}`, new Date(first.ajout).toLocaleDateString('fr-FR')]
  ].filter(Boolean);
  $('#stp-rec').innerHTML = rec.map(([a, b, c]) => `<div class="rec"><span>${esc(a)}</span><b title="${esc(b)}">${esc(b)}</b><small>${esc(c)}</small></div>`).join('') || '<p class="muted">Ajoute des livres pour voir tes records.</p>';
  const nUp = gs.reduce((n, g) => n + (g.upcoming?.length || 0), 0);
  $('#stp-ach').innerHTML = `<a class="btn" href="#achats">Voir la liste d'achats${nUp ? ` · ${nUp} tome${nUp > 1 ? 's' : ''} à paraître` : ''}</a>`;
}
/* ================= accueil ================= */
function renderHome() {
  const gs = groups(), act = active();
  const value = act.reduce((s2, i) => s2 + (typeof i.prix === 'number' ? i.prix : 0), 0);
  const toRead = gs.reduce((n, g) => n + g.unread, 0);
  const { up, miss } = achatsData();
  const missN = miss.reduce((n, m) => n + m.ts.length, 0);
  const loans = act.filter(i => i.prete).length;
  $('#hp-empty').hidden = !!gs.length; $('#hp-full').hidden = !gs.length;
  if (!gs.length) return;
  $('#hp-kpi').innerHTML = [[act.length, 'livres'], [gs.length, 'séries'], [euro(value) || '0 €', 'valeur'], [toRead, 'à lire']].map(([v, l]) => `<div class="kpi"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
  const tiles = [
    ['#series', 'Mes séries', `${gs.length} série${gs.length > 1 ? 's' : ''}`, '<path d="M4 4h4v16H4zM10 4h4v16h-4zM16.5 4.5l3.8 1-3.9 15-3.8-1z"/>'],
    ['#achats', 'À acheter', [up.length ? `${up.length} à paraître` : '', missN ? `${missN} manquant${missN > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ') || 'Rien pour l’instant', '<path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H6.2"/><circle cx="9.5" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/>'],
    ['#stats', 'Statistiques', `${pct(gs.reduce((n, g) => n + g.readT, 0), gs.reduce((n, g) => n + g.tomes.size, 0))} % lus`, '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'],
    loans ? ['loans', 'Livres prêtés', `${loans} en cours`, '<path d="M7 7h10v10M17 7 7 17"/>'] : null
  ].filter(Boolean);
  $('#hp-tiles').innerHTML = tiles.map(([h, t, sub, ic]) => `${h === 'loans' ? '<button type="button" class="hcard" id="hp-loans">' : `<a class="hcard" href="${h}">`}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ic}</svg><span><b>${esc(t)}</b><small>${esc(sub)}</small></span><i aria-hidden="true">›</i>${h === 'loans' ? '</button>' : '</a>'}`).join('');
  // derniers ajouts
  const recent = act.filter(i => i.ajout).sort((a, b) => b.ajout - a.ajout).slice(0, 12);
  $('#hp-recent-w').hidden = !recent.length;
  $('#hp-recent').innerHTML = recent.map(i => { const g = findGroup(i.serie, false); return `<a class="rc" href="#serie-${esc(g?.slug || slug(norm(i.serie)))}" title="${esc(i.serie + (typeof i.tome === 'number' ? ' T' + i.tome : '') + ' · ' + (i.version || 'Normale'))}">${coverHtml(itemCover(i, g), typeof i.tome === 'number' ? 'T' + i.tome : '—')}<span class="rc-n">${esc(i.serie)}</span><span class="rc-t">${typeof i.tome === 'number' ? 'T' + esc(i.tome) : ''}${isSpecial(i.version) ? ' · ' + esc(i.version) : ''}</span></a>`; }).join('');
  // prochaines sorties
  $('#hp-up').innerHTML = up.length ? up.slice(0, 4).map(({ g, x }) => `<a class="up" href="#serie-${esc(g.slug)}"><span class="up-d">${esc(fmtSortie(x.sortie))}</span><span class="up-n"><b>${esc(g.serie)}</b> — T${esc(x.t)}</span><span class="up-p">${x.prix || g.prix ? esc(euro(x.prix ?? g.prix)) : ''}</span></a>`).join('') + (up.length > 4 ? `<a class="linkb" href="#achats">Voir les ${up.length} sorties</a>` : '')
    : '<p class="muted">Aucune sortie annoncée pour l’instant.</p>';
  // à lire
  const unread = gs.filter(g => g.unread).sort((a, b) => b.unread - a.unread).slice(0, 5);
  $('#hp-read-w').hidden = !unread.length;
  $('#hp-read').innerHTML = unread.map(g => `<a class="up" href="#serie-${esc(g.slug)}"><span class="up-n"><b>${esc(g.serie)}</b></span><span class="up-p">${g.unread} à lire</span></a>`).join('');
}
document.addEventListener('click', e => { if (e.target.closest('#hp-loans')) { history.pushState(null, '', '#series'); render(); $('#loans').hidden = false; $('#loans').scrollIntoView({ block: 'nearest' }); } });
function scrollRecent(dir) { const r = $('#hp-recent'); r.scrollBy({ left: dir * r.clientWidth * 0.8, behavior: 'smooth' }); }
$('#hp-prev').addEventListener('click', () => scrollRecent(-1));
$('#hp-next').addEventListener('click', () => scrollRecent(1));
$('#hp-recent').addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); scrollRecent(e.key === 'ArrowLeft' ? -1 : 1); } });

/* ================= thème ================= */
function applyTheme(t) {
  const r = document.documentElement; r.classList.remove('t-light', 't-dark');
  if (t === 'light' || t === 'dark') r.classList.add('t-' + t);
  store.set('theme', t || 'auto');
}

/* ================= à acheter : à paraître + manquants ================= */
const MOIS_L = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
function achatsData() {
  const gs = groups().filter(g => !g.cat?.achatsMasque);
  const up = gs.flatMap(g => (g.upcoming || []).map(x => ({ g, x }))).sort((a, b) => sortieKey(a.x.sortie) - sortieKey(b.x.sortie));
  const withSuivies = view.achSuivies !== false;
  const miss = gs.filter(g => (g.items.length || (withSuivies && g.suivie))).map(g => {
    const upSet = new Set((g.upcoming || []).map(x => x.t));
    const catBy = new Map((g.cat?.tomes || []).map(x => [x.t, x]));
    const ts = g.missing.filter(t => !upSet.has(t));
    const cost = ts.reduce((s2, t) => s2 + (catBy.get(t)?.prix ?? g.prix ?? 0), 0);
    return { g, ts, cost, catBy };
  }).filter(m => m.ts.length);
  const so = view.achTri || 'nb';
  miss.sort((a, b) => so === 'az' ? a.g.serie.localeCompare(b.g.serie, 'fr') : so === 'cout' ? b.cost - a.cost : b.ts.length - a.ts.length || a.g.serie.localeCompare(b.g.serie, 'fr'));
  return { up, miss, hidden: groups().filter(g => g.cat?.achatsMasque) };
}
function renderAchats() {
  const { up, miss, hidden } = achatsData();
  const upCost = up.reduce((s2, { g, x }) => s2 + (x.prix ?? g.prix ?? 0), 0);
  const missN = miss.reduce((n, m) => n + m.ts.length, 0), missCost = miss.reduce((s2, m) => s2 + m.cost, 0);
  $('#ach-kpi').innerHTML = [[up.length, 'à paraître', upCost ? '≈ ' + euro(upCost) : ''], [missN, 'manquants', missCost ? '≈ ' + euro(missCost) : ''], [miss.length, `série${miss.length > 1 ? 's' : ''} à compléter`, '']]
    .map(([v, l, sub]) => `<div class="kpi"><b>${esc(v)}</b><span>${esc(l)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`).join('');
  const tab = view.achTab || 'up';
  for (const b of document.querySelectorAll('#ach-tabs [data-at]')) b.setAttribute('aria-pressed', String(b.dataset.at === tab));
  $('#ach-tabs [data-at="up"]').textContent = `À paraître (${up.length})`;
  $('#ach-tabs [data-at="miss"]').textContent = `Manquants (${missN})`;
  $('#ach-up').hidden = tab !== 'up'; $('#ach-miss').hidden = tab !== 'miss';

  // à paraître, regroupé par mois
  const byMonth = new Map();
  for (const it of up) { const p = sortieParts(it.x.sortie); const k = p.m ? `${p.y}-${String(p.m).padStart(2, '0')}` : `${p.y}`; if (!byMonth.has(k)) byMonth.set(k, []); byMonth.get(k).push(it); }
  $('#ach-up-list').innerHTML = up.length ? [...byMonth.entries()].map(([k, list]) => {
    const [y, m] = k.split('-');
    const tot = list.reduce((s2, { g, x }) => s2 + (x.prix ?? g.prix ?? 0), 0);
    return `<div class="mgrp"><h3>${m ? MOIS_L[+m - 1].replace(/^./, c => c.toUpperCase()) + ' ' + y : y + ' (date à préciser)'}<small>${list.length} tome${list.length > 1 ? 's' : ''}${tot ? ' · ≈ ' + esc(euro(tot)) : ''}</small></h3>
      ${list.map(({ g, x }) => `<a class="up" href="#serie-${esc(g.slug)}">${coverHtml([...eanCovers(x.ean), x.couv], 'T' + x.t, 'cv up-cv')}<span class="up-d">${esc(fmtSortie(x.sortie))}</span><span class="up-n"><b>${esc(g.serie)}</b> — T${esc(x.t)}${x.titre ? ' · ' + esc(x.titre) : ''}</span><span class="up-p">${x.prix || g.prix ? esc(euro(x.prix ?? g.prix)) : ''}</span></a>`).join('')}</div>`;
  }).join('') : '<p class="muted">Aucune sortie annoncée dans les listes de tomes actuelles. Clique sur « Vérifier les nouveautés » pour chercher.</p>';
  const checked = groups().filter(g => g.cat?.maj).map(g => g.cat.maj);
  $('#stp-next-s').textContent = checked.length ? `Listes vérifiées entre le ${new Date(Math.min(...checked)).toLocaleDateString('fr-FR')} et le ${new Date(Math.max(...checked)).toLocaleDateString('fr-FR')}.` : '';

  // manquants, regroupés par série
  $('#ach-sort').value = view.achTri || 'nb';
  $('#ach-suiv').checked = view.achSuivies !== false;
  $('#ach-miss-list').innerHTML = miss.length ? miss.map(({ g, ts, cost, catBy }) => {
    const shown = ts.slice(0, 30);
    const first = catBy.get(ts[0]);
    return `<div class="mb">${coverHtml([...eanCovers(first?.ean), first?.couv], g.serie.slice(0, 2), 'cv mini')}
      <div class="mb-b"><div class="mb-h"><a href="#serie-${esc(g.slug)}"><b>${esc(g.serie)}</b></a>${g.suivie ? ' <span class="type suiv" style="position:static">Suivie</span>' : ''}</div>
        <p class="sc-m">${esc([g.editeur, `${ts.length} manquant${ts.length > 1 ? 's' : ''}`, cost ? '≈ ' + euro(cost) : ''].filter(Boolean).join(' · '))}</p>
        <div class="mchips">${shown.map(t => `<button type="button" class="vs" data-mt="${esc(g.slug)}" data-t="${t}" title="${esc('T' + t + (catBy.get(t)?.titre ? ' · ' + catBy.get(t).titre : '') + (catBy.get(t)?.prix ?? g.prix ? ' · ' + euro(catBy.get(t)?.prix ?? g.prix) : '') + ' — cliquer pour l’ajouter quand tu l’as')}">T${t}</button>`).join('')}${ts.length > shown.length ? `<a class="vs plus" href="#serie-${esc(g.slug)}">+${ts.length - shown.length}</a>` : ''}</div></div>
      <button type="button" class="x" data-hide="${esc(g.slug)}" aria-label="Ne plus afficher ${esc(g.serie)} dans la liste d'achats" title="Ne plus afficher cette série ici">×</button></div>`;
  }).join('') : '<p class="muted">Aucun tome manquant : bravo !</p>';
  $('#ach-hidden').innerHTML = hidden.length ? `Séries masquées : ${hidden.map(g => `<button type="button" class="vs" data-unhide="${esc(g.slug)}" title="Réafficher dans la liste d'achats">${esc(g.serie)} ↺</button>`).join(' ')}` : '';
}
function achatsText() {
  const { up, miss } = achatsData();
  const L = [`À acheter — ${col?.nom || 'Ma bibliothèque'} (${new Date().toLocaleDateString('fr-FR')})`];
  if (up.length) { L.push('', 'À paraître :'); for (const { g, x } of up) L.push(`- ${fmtSortie(x.sortie)} · ${g.serie} T${x.t}${x.prix ? ' · ' + euro(x.prix) : ''}`); }
  if (miss.length) { L.push('', 'Manquants :'); for (const { g, ts, cost } of miss) L.push(`- ${g.serie}${g.editeur ? ' (' + g.editeur + ')' : ''} : ${ranges(ts).map(rangeLabel).join(', ')}${cost ? ' ≈ ' + euro(cost) : ''}`); }
  return L.join('\n').replace(/\u202f|\u00a0/g, ' ');
}
$('#ach-tabs').addEventListener('click', e => { const b = e.target.closest('[data-at]'); if (!b) return; view = { ...view, achTab: b.dataset.at }; saveView(); });
$('#ach-sort').addEventListener('change', () => { view = { ...view, achTri: $('#ach-sort').value }; saveView(); });
$('#ach-suiv').addEventListener('change', () => { view = { ...view, achSuivies: $('#ach-suiv').checked }; saveView(); });
$('#ach-back').addEventListener('click', () => goList());
$('#ach-copy').addEventListener('click', async () => {
  const t = achatsText();
  try { await navigator.clipboard.writeText(t); toast('Liste copiée : colle-la dans un message ou une note.'); }
  catch { $('#ach-copy-t').hidden = false; $('#ach-copy-t').value = t; $('#ach-copy-t').select(); toast('Copie automatique refusée : sélectionne le texte affiché et copie-le.'); }
});
function setMasque(sl, val) {
  const g = groups().find(x => x.slug === sl); if (!g) return;
  setDoc(doc(fs, 'collections', col.id, 'catalogue', sl), { ...(g.cat || { serie: g.serie, tomes: [], maj: 0 }), achatsMasque: val }).catch(err => toast('Erreur (' + err.code + ').'));
  toast(val ? `« ${g.serie} » n'apparaît plus dans la liste d'achats.` : `« ${g.serie} » est de nouveau dans la liste d'achats.`);
}
$('#ach').addEventListener('click', e => {
  const h = e.target.closest('[data-hide]'); if (h) { setMasque(h.dataset.hide, true); return; }
  const u = e.target.closest('[data-unhide]'); if (u) { setMasque(u.dataset.unhide, false); return; }
  const m = e.target.closest('[data-mt]'); if (!m) return;
  const g = groups().find(x => x.slug === m.dataset.mt); if (!g) return;
  const t = Number(m.dataset.t), c = (g.cat?.tomes || []).find(x => x.t === t) || {};
  openForm({ serie: g.serie, auteur: g.auteur, editeur: g.editeur, type: g.type, tome: t, version: 'Normale', titre: c.titre || '', prix: c.prix ?? g.prix ?? '', ean: c.ean || '' }, { mode: 'new' },
    'Tu viens de l’acheter ? Vérifie les infos (idéalement le code EAN du livre), puis « Enregistrer ».');
});

let checking = null;
const fmtDur = sec => sec < 60 ? `${Math.max(1, Math.round(sec))} s` : `${Math.round(sec / 60)} min`;
function renderCheck(msg) {
  const c = checking;
  const on = !!c;
  for (const b of document.querySelectorAll('[data-check]')) { b.textContent = on ? 'Arrêter la vérification' : 'Vérifier les nouveautés'; b.classList.toggle('danger', on); }
  let html = '';
  if (on) {
    const done = c.i, p = Math.round(100 * done / c.n);
    const per = done ? (Date.now() - c.t0) / done / 1000 : 2.4;
    html = `<div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="${c.n}" aria-valuenow="${done}" aria-label="Vérification des nouveautés"><i style="width:${p}%"></i></div>
      <p class="prog-t"><b>${done} / ${c.n} séries</b> · ${esc(c.cur || '')}${c.n - done > 0 ? ` · encore ≈ ${fmtDur(per * (c.n - done))}` : ''}${c.found ? ` · <span class="ok-t">${c.found} nouveau${c.found > 1 ? 'x' : ''} tome${c.found > 1 ? 's' : ''} trouvé${c.found > 1 ? 's' : ''}</span>` : ''}</p>`;
  } else if (msg) html = `<p class="prog-t">${msg}</p>`;
  for (const el of document.querySelectorAll('[data-check-s]')) el.innerHTML = html || el.dataset.idle || '';
  // bandeau en bas de l'écran quand on n'est pas sur une page qui montre la progression
  const pill = $('#check-pill');
  pill.hidden = !on || location.hash === '#achats' || !location.hash;
  if (on) $('#check-pill-t').textContent = `Nouveautés : ${c.i} / ${c.n} séries${c.found ? ` · ${c.found} trouvé${c.found > 1 ? 's' : ''}` : ''}`;
}
async function startCheck(force = false) {
  if (checking) { checking.stop = true; return; }
  const gs = groups().filter(g => (g.items.length || g.suivie)).sort((a, b) => (a.cat?.maj || 0) - (b.cat?.maj || 0));
  const todo = force ? gs : gs.filter(g => !g.cat?.maj || Date.now() - g.cat.maj > 7 * 864e5);
  if (!todo.length) { renderCheck(`Toutes tes listes ont été vérifiées il y a moins de 7 jours. <button type="button" class="linkb" data-force>Revérifier quand même</button>`); return; }
  checking = { stop: false, i: 0, n: todo.length, cur: '', found: 0, newUp: 0, t0: Date.now() };
  renderCheck();
  for (let i = 0; i < todo.length && !checking.stop; i++) {
    const g = todo[i];
    checking.cur = g.serie; checking.i = i; renderCheck();
    const before = new Set((cats.get(g.slug)?.tomes || []).map(x => x.t));
    await fetchCatalogue(g);
    await new Promise(r => setTimeout(r, 400));
    const after = cats.get(g.slug)?.tomes || [];
    checking.found += after.filter(x => !before.has(x.t)).length;
    checking.i = i + 1; renderCheck();
  }
  const c = checking; checking = null;
  renderCheck(`${c.stop ? 'Vérification arrêtée' : 'Vérification terminée'} : ${c.i} série${c.i > 1 ? 's' : ''} vérifiée${c.i > 1 ? 's' : ''}${c.found ? `, <span class="ok-t">${c.found} nouveau${c.found > 1 ? 'x' : ''} tome${c.found > 1 ? 's' : ''}</span>` : ', aucun nouveau tome'}.`);
  if (PAGES[location.hash]) PAGES[location.hash](); else render();
}
document.addEventListener('click', e => {
  if (e.target.closest('[data-check]')) { startCheck(); return; }
  if (e.target.closest('[data-force]')) startCheck(true);
});
$('#check-pill-stop').addEventListener('click', () => { if (checking) checking.stop = true; });
$('#stp-back').addEventListener('click', () => goList());

/* ================= taille des couvertures ================= */
function setCvClass(el) { el.classList.remove('cv-s', 'cv-m', 'cv-l'); el.classList.add('cv-' + (view.cvsize || 'm')); }
$('#cvsize').addEventListener('click', e => { const b = e.target.closest('[data-cvs]'); if (!b) return; view = { ...view, cvsize: b.dataset.cvs }; saveView(); renderView(); });

/* ================= icône de l'appli ================= */
const IC_COLORS = ['#d4213a', '#151515', '#1d4ed8', '#0f766e', '#7c3aed', '#c2410c', '#be185d', '#4d7c0f'];
const IC_DEFAULT = { mode: 'texte', texte: '本', fond: '#d4213a' };
let icKey = '';
const loadImg = src => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = src; });
async function drawIcon(cfg, size, round = false) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d');
  if (round) { const r = size * 0.18; x.beginPath(); x.moveTo(r, 0); x.arcTo(size, 0, size, size, r); x.arcTo(size, size, 0, size, r); x.arcTo(0, size, 0, 0, r); x.arcTo(0, 0, size, 0, r); x.closePath(); x.clip(); }
  if (cfg.mode === 'image' && cfg.img) {
    const im = await loadImg(cfg.img); x.drawImage(im, 0, 0, size, size);
  } else {
    x.fillStyle = cfg.fond || IC_DEFAULT.fond; x.fillRect(0, 0, size, size);
    const t = (cfg.texte || IC_DEFAULT.texte).slice(0, 2);
    try { await document.fonts.load(`400 ${size}px "Dela Gothic One"`, t); } catch {}
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `400 ${Math.round(size * ([...t].length > 1 ? 0.36 : 0.5))}px "Dela Gothic One", "Zen Kaku Gothic New", system-ui, sans-serif`;
    x.fillText(t, size / 2, size * 0.53);
  }
  return c.toDataURL('image/png');
}
function paintHanko(el, cfg) {
  if (cfg.mode === 'image' && cfg.img) { el.innerHTML = ''; const i = document.createElement('img'); i.src = cfg.img; i.alt = ''; el.appendChild(i); el.style.background = 'transparent'; }
  else { el.textContent = (cfg.texte || IC_DEFAULT.texte).slice(0, 2); el.style.background = cfg.fond || IC_DEFAULT.fond; el.classList.toggle('two', [...(cfg.texte || '')].length > 1); }
}
async function applyIcon(cfg, nom) {
  const key = JSON.stringify([cfg, nom]);
  if (key === icKey) return; icKey = key;
  const c = cfg || IC_DEFAULT;
  for (const h of document.querySelectorAll('.hanko')) paintHanko(h, c);
  if (!cfg) { $('#fav').href = 'icon-192.png'; $('#apple').href = 'icon-192.png'; $('#manifest').href = 'manifest.webmanifest'; return; }
  try {
    const [d64, d180, d192, d512] = await Promise.all([drawIcon(c, 64, true), drawIcon(c, 180), drawIcon(c, 192), drawIcon(c, 512)]);
    $('#fav').href = d64; $('#apple').href = d180;
    const base = new URL('./', location.href).href;
    const m = { name: nom || 'Ma bibliothèque', short_name: (nom || 'Bibliothèque').slice(0, 12), start_url: base, scope: base, display: 'standalone', background_color: '#151515', theme_color: '#151515', lang: 'fr',
      icons: [{ src: d192, sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: d512, sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: d512, sizes: '512x512', type: 'image/png', purpose: 'maskable' }] };
    $('#manifest').href = URL.createObjectURL(new Blob([JSON.stringify(m)], { type: 'application/manifest+json' }));
  } catch {}
}
// icône de la dernière visite, affichée dès l'ouverture (avant la connexion)
{ const last = store.get('icone', null); if (last) applyIcon(last.cfg, last.nom); }
// L'icône est rangée à part (collections/{id}/meta/icone) : une image pèse jusqu'à 150 Ko
// et ne doit pas être rechargée à chaque modification de la collection.
// Ancien emplacement (champ « icone » de la collection) : lu tant que le nouveau n'existe pas, puis recopié.
let iconMeta, unsubIcon = null;
const iconRef = id => doc(fs, 'collections', id || col.id, 'meta', 'icone');
const curIcon = () => iconMeta !== undefined ? iconMeta : (col?.icone || null);
function refreshIcon() {
  if (!col) return;
  applyIcon(curIcon(), col.nom); store.set('icone', { cfg: curIcon(), nom: col.nom });
  if ($('#settings')?.open) renderIconSettings();
}
function watchIcon(id) {
  unsubIcon && unsubIcon(); iconMeta = undefined;
  unsubIcon = onSnapshot(iconRef(id), snap => {
    if (snap.exists()) iconMeta = snap.data().cfg || null;
    else {
      iconMeta = undefined;
      if (!snap.metadata.fromCache && col?.id === id && col.icone) setDoc(iconRef(id), { cfg: col.icone }).then(() => updateDoc(doc(fs, 'collections', id), { icone: null })).catch(() => {});
    }
    refreshIcon();
  }, () => {});
}
function renderIconSettings() {
  const c = curIcon() || IC_DEFAULT;
  paintHanko($('#ic-prev'), c);
  $('#ic-txt').value = c.mode === 'texte' ? (c.texte || '') : '';
  $('#ic-cols').innerHTML = IC_COLORS.map(k => `<button type="button" class="sw" data-col="${k}" style="background:${k}" aria-label="Couleur ${k}" aria-pressed="${c.mode === 'texte' && (c.fond || IC_DEFAULT.fond) === k}"></button>`).join('');
}
function saveIcon(cfg) {
  setDoc(iconRef(), { cfg }).then(() => { stNote(cfg ? 'Icône mise à jour.' : 'Icône par défaut remise.'); if (col.icone) updateDoc(colRef(), { icone: null }).catch(() => {}); }).catch(e => stNote('Erreur : ' + e.code));
}
$('#ic-txt').addEventListener('change', () => { const t = $('#ic-txt').value.trim(); const c = curIcon()?.mode === 'texte' ? curIcon() : IC_DEFAULT; saveIcon({ mode: 'texte', texte: t || IC_DEFAULT.texte, fond: c.fond || IC_DEFAULT.fond }); });
$('#ic-cols').addEventListener('click', e => { const b = e.target.closest('[data-col]'); if (!b) return; const c = curIcon()?.mode === 'texte' ? curIcon() : IC_DEFAULT; saveIcon({ mode: 'texte', texte: $('#ic-txt').value.trim() || c.texte || IC_DEFAULT.texte, fond: b.dataset.col }); });
$('#ic-img-btn').addEventListener('click', () => $('#ic-file').click());
$('#ic-file').addEventListener('change', async () => {
  const f = $('#ic-file').files[0]; $('#ic-file').value = ''; if (!f) return;
  try {
    const bmp = await createImageBitmap(f);
    // 384 px suffisent pour l'icône (affichée au plus en 512 px), et la limite passe de 400 à 150 Ko
    const side = Math.min(bmp.width, bmp.height), c = document.createElement('canvas'); c.width = c.height = 384;
    c.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 384, 384);
    let q = 0.85, data = c.toDataURL('image/jpeg', q);
    while (data.length > 150000 && q > 0.4) { q -= 0.15; data = c.toDataURL('image/jpeg', q); }
    saveIcon({ mode: 'image', img: data });
  } catch { stNote('Impossible de lire cette image.'); }
});
$('#ic-reset').addEventListener('click', () => saveIcon(null));

/* ================= tri et filtre de la liste ================= */
const SORTS = {
  az: (a, b) => a.serie.localeCompare(b.serie, 'fr', { sensitivity: 'base' }),
  recent: (a, b) => b.recent - a.recent,
  manque: (a, b) => b.missing.length - a.missing.length,
  valeur: (a, b) => b.value - a.value,
  alire: (a, b) => b.unread - a.unread,
};
// textes normalisés d'une série et de ses livres, calculés une fois par instantané
const hayCache = new WeakMap();
function groupHay(g) {
  let h = hayCache.get(g); if (h) return h;
  const txt = t => { const n = norm(t); return { n, w: n.split(' ').filter(Boolean) }; };
  const seen = new Set(), its = [];
  for (const i of g.all || []) { const t = [i.serie, i.auteur, i.editeur, i.titre, i.version].join(' '); if (!seen.has(t)) { seen.add(t); its.push(txt(t)); } }
  h = { main: txt([g.serie, g.auteur, g.editeur].join(' ')), its };
  hayCache.set(g, h); return h;
}
let visCache = null;
function visibleGroups(gs = groups()) {
  const sig = [search, filterType, !!view.unread, view.sort || 'az'].join('§');
  if (visCache && visCache.gs === gs && visCache.sig === sig) return visCache.out.slice();
  const q = norm(search), qws = q.split(' ').filter(w => w && !STOP.has(w));
  const fz = h => qws.length ? qws.reduce((sum, w) => sum + wordScore(w, h.w), 0) / qws.length : 0;
  const hit = h => h.n.includes(q) || fz(h) >= 0.75;
  const list = gs.filter(g => (filterType === 'Tous' || g.type === filterType) && (!view.unread || g.unread > 0) &&
    (!q || (h => hit(h.main) || h.its.some(hit))(groupHay(g))));
  const cmp = SORTS[view.sort] || SORTS.az;
  const out = list.sort((a, b) => cmp(a, b) || SORTS.az(a, b));
  visCache = { gs, sig, out };
  return out.slice();
}
$('#sort').addEventListener('change', () => { view = { ...view, sort: $('#sort').value }; saveView(); });
$('#only-unread').addEventListener('click', () => { view = { ...view, unread: !view.unread }; saveView(); });

/* ================= livres prêtés ================= */
function renderLoans() {
  const loans = items.filter(i => i.prete && !i.retire).sort((a, b) => (a.pretLe || '').localeCompare(b.pretLe || ''));
  $('#s-loan-btn').hidden = !loans.length;
  $('#s-loan').textContent = loans.length;
  if (!loans.length) $('#loans').hidden = true;
  $('#loans-list').innerHTML = loans.map(i => `<div class="lrow" style="grid-template-columns:minmax(0,1fr) auto"><div><div class="t">${esc(i.serie)}${typeof i.tome === 'number' ? ' — T' + esc(i.tome) : ''}${isSpecial(i.version) ? ' · ' + esc(i.version) : ''}</div>
    <div class="s">${esc([i.pretA ? 'Prêté à ' + i.pretA : 'Prêté', i.pretLe ? 'le ' + frDate(i.pretLe) : ''].filter(Boolean).join(' '))}</div></div>
    <div class="lbtn"><button class="btn main" type="button" data-back="${esc(i.id)}">Rendu</button></div></div>`).join('');
}
$('#s-loan-btn').addEventListener('click', () => { const p = $('#loans'); p.hidden = !p.hidden; if (!p.hidden) p.scrollIntoView({ block: 'nearest' }); });
$('#loans-close').addEventListener('click', () => { $('#loans').hidden = true; });
$('#loans-list').addEventListener('click', e => {
  const b = e.target.closest('[data-back]'); if (!b) return;
  updateDoc(doc(itemsRef(), b.dataset.back), { prete: false, pretA: '', pretLe: '', maj: Date.now() }).catch(err => toast('Erreur (' + err.code + ').'));
  toast('Livre marqué comme rendu.');
});

/* ================= page d'une série ================= */
let previewG = null; const justCreated = new Set(); const autoTried = new Map();
const PAGES = { '#stats': () => renderStats(), '#achats': () => renderAchats() };
const onHome = () => !location.hash || location.hash === '#';
const onList = () => location.hash === '#series';
function currentSlug() { const h = decodeURIComponent(location.hash.slice(1)); return h === 'apercu' ? '§apercu' : h.startsWith('serie-') ? h.slice(6) : null; }
function renderSerie() {
  const page = PAGES[location.hash];
  $('#stp').hidden = location.hash !== '#stats'; $('#ach').hidden = location.hash !== '#achats';
  $('#hp').hidden = !onHome();
  if (onHome()) {
    $('#sv').hidden = true; $('main').hidden = true; $('#dups').hidden = true; $('#types').hidden = true;
    document.body.classList.remove('on-serie'); renderHome(); return;
  }
  if (page) {
    $('#sv').hidden = true; $('main').hidden = true; $('#dups').hidden = true; $('#types').hidden = true;
    document.body.classList.add('on-serie'); page(); return;
  }
  const sl = currentSlug();
  const isPrev = sl === '§apercu';
  const g = isPrev ? previewG : (sl ? groups().find(x => x.slug === sl) : null);
  if (isPrev && !previewG) { history.replaceState(null, '', '#series'); }
  const onPage = !!g;
  $('#sv-more').hidden = isPrev;
  document.body.classList.toggle('on-serie', onPage);
  if (isPrev) $('#sv-bulk').open = true;
  $('#sv-type-l').hidden = !isPrev;
  $('#sv-prev').hidden = !isPrev;
  $('#sv').hidden = !onPage;
  $('main').hidden = onPage;
  $('#dups').hidden = onPage || !duplicatePairs().length;
  $('#types').hidden = onPage;
  if (sl && !isPrev && !g && items.length && !justCreated.has(sl)) { history.replaceState(null, '', '#series'); }
  if (!g) return;
  const catBy = new Map((g.cat?.tomes || []).map(x => [x.t, x]));
  const nums = new Set([...g.tomes.keys()].filter(k => k !== null));
  for (const t of catBy.keys()) nums.add(t);
  for (let i = 1; i <= g.total; i++) nums.add(i);
  let list = [...nums].sort((a, b) => a - b);
  if (g.tomes.has(null)) list.push(null);
  if (!V('S_unowned') && !isPrev) list = list.filter(t => g.tomes.has(t) || (V('S_retired') && g.rtomes?.has(t)));
  $('#sv-grid').classList.toggle('nocv', !V('S_cover'));
  setCvClass($('#sv-grid'));
  for (const b of document.querySelectorAll('#cvsize [data-cvs]')) b.setAttribute('aria-pressed', String(b.dataset.cvs === (view.cvsize || 'm')));
  const owned = [...g.tomes.keys()].length;
  $('#sv-title').textContent = g.serie;
  $('#sv-who').textContent = [g.type, g.auteur, g.editeur].filter(Boolean).join(' · ');
  const order = isPrev ? [] : visibleGroups();
  const pos = order.findIndex(x => x.slug === g.slug);
  const pv = pos > 0 ? order[pos - 1] : null, nx = pos >= 0 && pos < order.length - 1 ? order[pos + 1] : null;
  $('#sv-prev-s').hidden = !pv; $('#sv-next-s').hidden = !nx;
  $('#sv-prev-s').dataset.go = pv?.slug || ''; $('#sv-next-s').dataset.go = nx?.slug || '';
  $('#sv-prev-s').title = pv ? 'Série précédente : ' + pv.serie : ''; $('#sv-next-s').title = nx ? 'Série suivante : ' + nx.serie : '';
  $('#sv-next-s').querySelector('span').textContent = nx ? nx.serie : '';
  $('#sv-prev-s').querySelector('span').textContent = pv ? pv.serie : '';
  $('#sv-stats').textContent = [g.cat?.tomes?.length ? `${owned} tome${owned > 1 ? 's' : ''} sur ${g.total}` : `${owned} tome${owned > 1 ? 's' : ''}`, g.special ? `${g.special} version${g.special > 1 ? 's' : ''} spéciale${g.special > 1 ? 's' : ''}` : '', g.value ? euro(g.value) : '', g.tomes.size ? (g.unread ? `${g.readT} lu${g.readT > 1 ? 's' : ''}` : 'tout lu') : ''].filter(Boolean).join(' · ');
  let st;
  if (isPrev) {
    $('#sv-type').innerHTML = types().map(t => `<option ${t === g.type ? 'selected' : ''}>${esc(t)}</option>`).join('');
    const n = g.cat?.tomes?.length || 0;
    $('#sv-all').textContent = n ? `Ajouter toute la série (${n} tome${n > 1 ? 's' : ''})` : 'Ajouter toute la série';
    $('#sv-all').disabled = !n || fetching.has(g.slug);
    st = fetching.has(g.slug) ? (n ? `${n} tome${n > 1 ? 's' : ''} trouvé${n > 1 ? 's' : ''} pour l'instant, recherche des autres…` : 'Recherche de tous les tomes de cette série…') : g.cat?.tomes?.length ? `Aperçu, pas encore dans ta collection · ${g.cat.tomes.length} tome${g.cat.tomes.length > 1 ? 's' : ''} trouvé${g.cat.tomes.length > 1 ? 's' : ''}. Coche tes tomes ou ajoute la série.` : 'Aucun tome numéroté trouvé pour cette série. Utilise plutôt le scan ou « À la main ».';
  }
  else if (fetching.has(g.slug)) st = 'Recherche de la liste des tomes…';
  else if (g.cat?.tomes?.length) st = `${g.cat.tomes.length} tome${g.cat.tomes.length > 1 ? 's' : ''} connu${g.cat.tomes.length > 1 ? 's' : ''} · liste du ${new Date(g.cat.maj).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}`;
  else if (g.cat) st = 'Aucune liste de tomes trouvée : seuls tes tomes sont affichés.';
  else st = navigator.onLine ? 'Liste des tomes pas encore cherchée.' : 'Hors ligne : la liste des tomes sera cherchée au retour du réseau.';
  $('#sv-status').textContent = st;
  $('#sv-refresh').disabled = fetching.has(g.slug);
  for (const [id, v] of [['#sv-from', g.missing[0] || ''], ['#sv-to', g.total || '']]) { const el = $(id); if (!el.value || el.value === el.dataset.auto) { el.value = v; el.dataset.auto = String(v); } }
  $('#sv-grid').innerHTML = list.map(t => {
    const own = g.tomes.get(t), c = catBy.get(t);
    const label = t === null ? '—' : 'T' + t;
    const ret = V('S_retired') ? (g.rtomes?.get(t) || []) : [];
    const srcs = own ? own.flatMap(it => itemCover(it, g)) : [...eanCovers(c?.ean), c?.couv, ...ret.flatMap(it => itemCover(it, g))];
    const titre = V('S_title') ? (own ? own.find(i => i.titre)?.titre : c?.titre) || '' : '';
    const soon = !own && c && isUpcoming(c.sortie);
    const info = [soon ? 'Sortie : ' + fmtSortie(c.sortie) : '', titre, V('S_price') && !own && c?.prix ? euro(c.prix) : ''].filter(Boolean).join(' · ');
    const autres = V('S_autres') && c?.autres?.length ? 'Existe aussi : ' + c.autres.join(', ') : '';
    const vs = own ? own.slice().sort((a, b) => (isSpecial(a.version) ? 1 : 0) - (isSpecial(b.version) ? 1 : 0)) : [];
    const allLu = own && own.every(i => i.lu);
    const luBtn = own && V('S_lu') ? `<button type="button" class="${V('S_cover') ? 'tc-lu' : 'vs lu'}${allLu ? ' on' : ''}" data-lu="${t ?? ''}" aria-pressed="${allLu}" title="${allLu ? 'Lu — cliquer pour marquer comme non lu' : 'Non lu — cliquer pour marquer comme lu'}">${allLu ? '✓ Lu' : 'Non lu'}</button>` : '';
    const loans = (own || []).filter(i => i.prete).map(i => 'Prêté' + (i.pretA ? ' à ' + i.pretA : ''));
    const row = [...vs, ...ret].map(verChip).join('') + (V('S_cover') ? '' : luBtn)
      + (!own && t !== null ? `<button type="button" class="have" data-have="${t}">${ret.length ? 'Je l’ai de nouveau' : 'Je l\'ai'}</button>` : '');
    const openLbl = own ? `Ouvrir la fiche du ${label}` : ret.length ? `Ouvrir la fiche du ${label} (retiré)` : `Ajouter le ${label}`;
    const full = [label, titre, autres].filter(Boolean).join(' — ');
    return `<div class="tc${own ? ' own' : ''}${soon ? ' soon' : ''}">
      ${V('S_cover') ? `<div class="tc-cvw"><button type="button" class="tc-open" data-open="${t ?? ''}" aria-label="${esc(openLbl)}" title="${esc(full)}">${coverHtml(srcs, label)}<span class="tc-num">${esc(label)}</span>${own ? '<span class="tc-ok" aria-hidden="true">✓</span>' : ''}${soon ? '<span class="tc-soon">À paraître</span>' : ''}</button>${luBtn}</div>`
                     : `<button type="button" class="tc-open tc-n" data-open="${t ?? ''}" aria-label="${esc(openLbl)}"><b>${esc(label)}</b>${own ? '<span class="tc-ok inl" aria-hidden="true">✓</span>' : ''}</button>`}
      ${info || autres || loans.length ? `<button type="button" class="tc-open tc-t" data-open="${t ?? ''}" tabindex="-1" title="${esc(full)}">${loans.length ? `<span class="loan-t">${esc(loans.join(', '))}</span>${info || autres ? ' · ' : ''}` : ''}${esc(info)}${info && autres ? '<br>' : ''}${autres ? `<em>${esc(autres)}</em>` : ''}</button>` : ''}
      ${row ? `<div class="tc-row">${row}</div>` : ''}
    </div>`;
  }).join('') || `<p class="muted">Aucun tome à afficher avec tes réglages d'affichage (Réglages → Affichage).</p>`;
  // mise à jour automatique : une seule tentative toutes les 10 minutes par série (évite une boucle si le réseau échoue)
  if (!isPrev && navigator.onLine && !fetching.has(g.slug) && !justCreated.has(g.slug) && (!g.cat || Date.now() - (g.cat.maj || 0) > 30 * 864e5) && Date.now() - (autoTried.get(g.slug) || 0) > 10 * 60e3) {
    autoTried.set(g.slug, Date.now()); fetchCatalogue(g);
  }
}
let listScroll = 0;
function goHome() {
  document.body.classList.remove('on-serie');
  $('#results').hidden = true; $('#loans').hidden = true;
  if (location.hash) history.pushState(null, '', location.pathname);
  render(); window.scrollTo(0, 0);
}
function goList() {
  document.body.classList.remove('on-serie');
  $('#results').hidden = true; $('#loans').hidden = true;
  if (!onList()) history.pushState(null, '', '#series');
  render(); window.scrollTo(0, listScroll);
}
window.addEventListener('hashchange', () => {
  $('#sv-from').value = ''; $('#sv-to').value = '';
  render();
  window.scrollTo(0, onList() ? listScroll : 0);
  renderCheck();
});
// on mémorise la position dans la liste avant d'ouvrir une série
document.addEventListener('click', e => { if (onList() && e.target.closest('#list a.head, #stats-btn, #achats-btn')) listScroll = window.scrollY; }, true);
window.addEventListener('popstate', () => { if (onList()) { render(); window.scrollTo(0, listScroll); } else if (onHome()) render(); });
$('#home').addEventListener('click', e => { e.preventDefault(); $('#q').value = ''; search = ''; goHome(); });
$('#toast-x').addEventListener('click', () => { $('#toast').hidden = true; });
// fenêtres : croix, clic à côté
document.addEventListener('click', e => { const x = e.target.closest('[data-close]'); if (x) x.closest('dialog')?.close(); });
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', e => { if (e.target === d) d.close(); });
document.addEventListener('keydown', e => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
  if (e.key === '/' && !typing && !document.querySelector('dialog[open]')) { e.preventDefault(); $('#q').focus(); $('#q').select(); return; }
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !typing && !document.querySelector('dialog[open]') && currentSlug() && currentSlug() !== '§apercu') {
    const b = $(e.key === 'ArrowLeft' ? '#sv-prev-s' : '#sv-next-s'); if (!b.hidden) b.click(); return;
  }
  if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;   // Échap ferme déjà les fenêtres
  if (!$('#cam').hidden) { closeCam(); return; }
  if (typing && document.activeElement.value) return;                     // Échap vide d'abord le champ
  if (!$('#results').hidden) { $('#results').hidden = true; return; }
  if (!$('#loans').hidden) { $('#loans').hidden = true; return; }
  if (currentSlug() || PAGES[location.hash]) { goList(); return; }
  if (onList()) goHome();
});

/* ================= liste de tous les tomes d'une série ================= */
function matchesSeries(r, g) { return [r.serie, r.serieAlt].some(n => n && (norm(n) === g.key || similar(n, g.serie))); }
async function searchTomes(g, extra = []) {
    const name = g.serie.replace(/["\\]/g, ' ').trim();
    const [b, gg] = await Promise.allSettled([bnfPaged('bib.title all "' + name + '"'), googlePaged('intitle:"' + name + '"')]);
    const all = [...(b.status === 'fulfilled' ? b.value : []), ...(gg.status === 'fulfilled' ? gg.value : [])];
    if (b.status === 'rejected' && gg.status === 'rejected' && !extra.length) throw new Error('réseau');
    return pickTomes(g, [...all, ...extra]);
}
// choisit, pour chaque numéro de tome, la fiche la plus crédible (sans appel réseau)
function pickTomes(g, all) {
    all = all.filter(r => Number.isInteger(r.tome) && r.tome > 0 && r.tome < 400 && matchesSeries(r, g));
    // 1. pas de romans, light novels, artbooks… dans une série de BD / manga
    if (!/roman/i.test(g.type)) all = all.filter(r => !/\b(roman|novel|light novel|artbook|art book|guide officiel|fanbook|databook|anime comics|coloriage|calendrier)\b/i.test(norm(r._full || '')));
    // 2. même éditeur
    const pub = norm(g.editeur).split(' ')[0];
    if (pub) { const same = all.filter(r => !r.editeur || norm(r.editeur).includes(pub)); if (same.length) all = same; }
    // 3. début de code EAN de tes livres : sert seulement à départager (score)
    const owned = g.items.map(i => i.ean).filter(e => /^97[89]\d{10}$/.test(e || ''));
    const pref = owned.length ? mostCommon(owned.map(e => e.slice(0, 8))) : '';
    // (pas de filtre strict sur le code : un éditeur peut changer de préfixe, ex. 978-2-8094 → 979-10-391)
    // 4. prix cohérent avec la série (un roman ou un coffret coûte bien plus cher)
    if (g.prix) all = all.filter(r => !(typeof r.prix === 'number' && (r.prix > g.prix * 1.6 || r.prix < g.prix * 0.6)) || isSpecial(r.version));
    const ownedEan = new Map(g.items.filter(i => i.ean && !isSpecial(i.version)).map(i => [i.tome, i.ean]));
    const score = r => (r.ean && ownedEan.get(r.tome) === r.ean ? 100 : 0) + (pref && r.ean?.startsWith(pref) ? 10 : 0) + (r.ean ? 3 : 0) + (r.couv ? 1 : 0) + (g.prix && typeof r.prix === 'number' ? 5 - Math.min(5, Math.abs(r.prix - g.prix)) : 0);
    const by = new Map();
    for (const r of all) {
      const cur = by.get(r.tome) || { t: r.tome, autres: [], cands: [] };
      if (isSpecial(r.version)) { if (!cur.autres.includes(r.version)) cur.autres.push(r.version); }
      else cur.cands.push(r);
      by.set(r.tome, cur);
    }
    for (const cur of by.values()) {
      const best = cur.cands.sort((a, b) => score(b) - score(a))[0];
      if (!best) continue;
      // on complète seulement avec des fiches du MÊME code EAN
      const twins = cur.cands.filter(r => r !== best && (!best.ean || r.ean === best.ean));
      for (const k of ['ean', 'titre', 'prix', 'couv', 'sortie']) { cur[k] = best[k]; if (cur[k] === null || cur[k] === undefined || cur[k] === '') cur[k] = twins.find(r => r[k] !== null && r[k] !== undefined && r[k] !== '')?.[k]; }
      cur.src = [...new Set([best, ...twins].map(r => r.src))].join(' + ');
    }
    return [...by.values()].sort((a, b) => a.t - b.t).map(x => ({ t: x.t, ean: x.ean || '', titre: x.titre || '', prix: x.prix ?? null, couv: x.couv || '', sortie: x.sortie || '', autres: x.autres, src: x.src || '' }));
}
async function fetchCatalogue(g) {
  if (fetching.has(g.slug)) return;
  fetching.add(g.slug); renderSerie();
  try {
    const found = await searchTomes(g);
    const merged = new Map((g.cat?.tomes || []).map(x => [x.t, x]));
    for (const x of found) {
      const old = merged.get(x.t);
      // on garde les infos déjà connues quand la nouvelle fiche ne les a pas
      merged.set(x.t, old ? Object.fromEntries(Object.keys({ ...old, ...x }).map(k => [k, (x[k] === '' || x[k] === null || x[k] === undefined || (Array.isArray(x[k]) && !x[k].length)) ? old[k] : x[k]])) : x);
    }
    const tomes = [...merged.values()].sort((a, b) => a.t - b.t);
    await setDoc(doc(fs, 'collections', col.id, 'catalogue', g.slug), { ...(g.cat || {}), serie: g.serie, tomes, maj: Date.now() });
  } catch (e) {
    toast(e.code === 'permission-denied' ? 'Impossible d’enregistrer la liste des tomes : mets à jour les règles Firestore (voir le guide).' : 'Liste des tomes introuvable pour le moment (réseau ?).');
  } finally { fetching.delete(g.slug); render(); }
}
async function addTomes(g, nums) {
  const fromPreview = g === previewG;
  if (fromPreview) {
    g.type = $('#sv-type').value || g.type;
    justCreated.add(g.slug);
    setDoc(doc(fs, 'collections', col.id, 'catalogue', g.slug), { serie: g.serie, auteur: g.auteur, editeur: g.editeur, type: g.type, tomes: g.cat?.tomes || [], maj: Date.now(), suivie: true }).catch(() => {});
  }
  const catBy = new Map((g.cat?.tomes || []).map(x => [x.t, x]));
  const todo = nums.filter(t => !g.tomes.has(t));
  if (!todo.length) { toast('Tu as déjà tous ces tomes.'); return; }
  for (let i = 0; i < todo.length; i += 400) {
    const b = writeBatch(fs);
    for (const t of todo.slice(i, i + 400)) {
      const c = catBy.get(t) || {};
      b.set(doc(itemsRef()), { ...cleanItem({ serie: g.serie, tome: t, version: 'Normale', titre: c.titre, auteur: g.auteur, editeur: g.editeur, type: g.type, prix: c.prix ?? g.prix, ean: c.ean, couv: '' }), ajout: Date.now(), maj: Date.now(), par: me.email });
    }
    b.commit().catch(err => toast('Erreur d’enregistrement (' + err.code + ').'));
  }
  toast(todo.length === 1 ? `T${todo[0]} ajouté à ta collection.` : `${todo.length} tomes ajoutés (${rangeLabelList(todo)}).`);
  if (fromPreview) { previewG = null; history.replaceState(null, '', '#serie-' + g.slug); render(); }
}
const rangeLabelList = a => ranges(a).map(rangeLabel).join(', ');
const curGroup = () => { const sl = currentSlug(); return sl === '§apercu' ? previewG : sl ? groups().find(x => x.slug === sl) : null; };
async function openPreview(seed, extra) {
  const existing = findGroup(seed.serie);
  if (existing) { location.hash = 'serie-' + existing.slug; return; }
  const key = norm(seed.serie);
  previewG = { key, slug: slug(key), serie: seed.serie, auteur: seed.auteur || '', editeur: seed.editeur || '', type: seed.type || types()[0], prix: null, tomes: new Map(), items: [], cat: null, total: 0, missing: [], special: 0, value: 0 };
  $('#results').hidden = true;
  if (location.hash === '#apercu') render(); else location.hash = 'apercu';
  const pg = previewG;
  const setTomes = tomes => {
    pg.cat = { tomes, maj: Date.now() };
    pg.total = Math.max(0, ...tomes.map(x => x.t));
    pg.missing = Array.from({ length: pg.total }, (_, i) => i + 1);
    pg.prix = num(mostCommon(tomes.filter(x => typeof x.prix === 'number').map(x => String(x.prix))));
  };
  setTomes(pickTomes(pg, extra || []));   // affichage immédiat avec les résultats déjà trouvés
  fetching.add(pg.slug); render();
  try {
    const tomes = await searchTomes(pg, extra);
    if (tomes.length >= (pg.cat?.tomes?.length || 0)) setTomes(tomes);
  } catch { if (!pg.cat?.tomes?.length) toast('Recherche des tomes impossible pour le moment (réseau ?).'); }
  finally { fetching.delete(pg.slug); render(); }
}
$('#sv-follow').addEventListener('click', () => {
  const g = previewG; if (!g) return;
  g.type = $('#sv-type').value || g.type;
  justCreated.add(g.slug);
  setDoc(doc(fs, 'collections', col.id, 'catalogue', g.slug), { serie: g.serie, auteur: g.auteur, editeur: g.editeur, type: g.type, tomes: g.cat?.tomes || [], maj: Date.now(), suivie: true })
    .catch(err => toast(err.code === 'permission-denied' ? 'Ajout refusé : mets à jour les règles Firestore (voir le guide).' : 'Erreur d’enregistrement (' + err.code + ').'));
  previewG = null; history.replaceState(null, '', '#serie-' + g.slug); render();
  toast(`« ${g.serie} » ajoutée à ta collection, sans tome pour l'instant. Coche tes tomes quand tu veux.`);
});
$('#sv-all').addEventListener('click', () => { const g = previewG; if (!g?.cat?.tomes?.length) return; addTomes(g, g.cat.tomes.map(x => x.t)); });
$('#sv-back').addEventListener('click', () => goList());
$('#sv-more-btn').addEventListener('click', e => { e.stopPropagation(); const o = !$('#sv-more').classList.contains('open'); $('#sv-more').classList.toggle('open', o); $('#sv-more-btn').setAttribute('aria-expanded', String(o)); });
document.addEventListener('click', e => { if (!e.target.closest('#sv-more')) { $('#sv-more').classList.remove('open'); $('#sv-more-btn').setAttribute('aria-expanded', 'false'); } });
for (const id of ['#sv-refresh', '#sv-edit']) $(id).addEventListener('click', () => $('#sv-more').classList.remove('open'));
$('#sv-help').addEventListener('click', () => { const t = $('#sv-help-t'); t.hidden = !t.hidden; $('#sv-help').setAttribute('aria-expanded', String(!t.hidden)); });
$('#sv-bulk').open = store.get('bulk-open', false);
$('#sv-bulk').addEventListener('toggle', () => { if (currentSlug() !== '§apercu') store.set('bulk-open', $('#sv-bulk').open); });
for (const id of ['#sv-prev-s', '#sv-next-s']) $(id).addEventListener('click', () => { const s2 = $(id).dataset.go; if (s2) location.hash = 'serie-' + s2; });
$('#sv-refresh').addEventListener('click', () => { const g = curGroup(); if (g) fetchCatalogue(g); });
$('#sv-edit').addEventListener('click', () => { const g = curGroup(); if (g) openSerie(g.key); });
$('#sv-range').addEventListener('click', () => {
  const g = curGroup(); if (!g) return;
  const a = parseInt($('#sv-from').value, 10), b = parseInt($('#sv-to').value, 10);
  if (!(a > 0) || !(b >= a) || b - a > 300) { toast('Indique un intervalle valide, par exemple du T1 au T12.'); return; }
  addTomes(g, Array.from({ length: b - a + 1 }, (_, i) => a + i));
  $('#sv-from').value = ''; $('#sv-to').value = '';
});
function setLu(list, val) {
  const todo = list.filter(i => !!i.lu !== val);
  for (let i = 0; i < todo.length; i += 400) { const b = writeBatch(fs); for (const it of todo.slice(i, i + 400)) b.update(doc(itemsRef(), it.id), { lu: val, maj: Date.now() }); b.commit().catch(err => toast('Erreur (' + err.code + ').')); }
  return todo.length;
}
$('#sv-read').addEventListener('click', () => {
  const g = curGroup(); if (!g) return;
  const a = parseInt($('#sv-from').value, 10), b = parseInt($('#sv-to').value, 10);
  if (!(a > 0) || !(b >= a)) { toast('Indique un intervalle valide, par exemple du T1 au T12.'); return; }
  const list = g.items.filter(i => typeof i.tome === 'number' && i.tome >= a && i.tome <= b);
  const n = setLu(list, true);
  toast(n ? `${n} livre${n > 1 ? 's' : ''} marqué${n > 1 ? 's' : ''} comme lu${n > 1 ? 's' : ''} (T${a} à T${b}).` : 'Ces tomes étaient déjà marqués comme lus (seuls les tomes que tu as comptent).');
});
$('#sv-grid').addEventListener('click', e => {
  const g = curGroup(); if (!g) return;
  const op = e.target.closest('[data-open]');
  if (op) {
    const t = op.dataset.open === '' ? null : Number(op.dataset.open);
    const own = (g.tomes.get(t) || []).slice().sort((a, b) => (isSpecial(a.version) ? 1 : 0) - (isSpecial(b.version) ? 1 : 0));
    const it = own[0] || (g.rtomes?.get(t) || [])[0];
    if (it) { openForm(it, { mode: 'edit', id: it.id }, own.length > 1 ? `Tu as ${own.length} versions de ce tome : les autres s'ouvrent depuis leur bouton sous la couverture.` : ''); return; }
    const c = (g.cat?.tomes || []).find(x => x.t === t) || {};
    openForm({ serie: g.serie, auteur: g.auteur, editeur: g.editeur, type: g.type, tome: t, version: 'Normale', titre: c.titre || '', prix: c.prix ?? g.prix ?? '', ean: c.ean || '' }, { mode: 'new' },
      'Tu n’as pas encore ce tome : vérifie les infos puis « Enregistrer » pour l’ajouter.' + (c.ean ? ' Si tu as le livre en main, compare le code EAN avec celui du livre.' : ''));
    return;
  }
  const lu = e.target.closest('[data-lu]');
  if (lu) { const t = lu.dataset.lu === '' ? null : Number(lu.dataset.lu); const own = g.tomes.get(t) || []; setLu(own, !own.every(i => i.lu)); return; }
  const h = e.target.closest('[data-have]');
  if (h) { h.disabled = true; addTomes(g, [Number(h.dataset.have)]); return; }
  const v = e.target.closest('[data-id]');
  if (v) { const it = items.find(i => i.id === v.dataset.id); if (it) openForm(it, { mode: 'edit', id: it.id }); return; }
  const a = e.target.closest('[data-add]');
  if (a) { const t = a.dataset.tome; const c = (g.cat?.tomes || []).find(x => x.t === Number(t)); openForm({ serie: g.serie, auteur: g.auteur, editeur: g.editeur, type: g.type, tome: t === '' ? null : Number(t), version: 'Normale', prix: g.prix ?? '' }, { mode: 'new' }, 'Nouvelle version de ce tome : indique laquelle (Collector, Édition limitée…).' + (c?.autres?.length ? ' Connues : ' + c.autres.join(', ') + '.' : '')); }
});

/* ================= recherche dans les bases de livres ================= */
const MANGA_PUB = /ki-?oon|kana|pika|kurokawa|tonkam|kaz[eé]|crunchyroll|akata|doki|mangetsu|meian|nobi|komikku|vega|delcourt.?tonkam|panini manga|soleil manga|glénat manga|glenat manga|ototo|black box|naban|h2t|taifu|kotoji|noeve|michel lafon manga|casterman.?sakka|sakka|isan manga|ankama manga|hachette manga|mana books/i;
function guessVersion(t) {
  const s = norm(t);
  if (/collector/.test(s)) return 'Collector';
  if (/edition limitee|tirage limite|limited/.test(s)) return 'Limité';
  if (/integrale/.test(s)) return 'Intégrale';
  if (/coffret/.test(s)) return 'Coffret';
  if (/perfect/.test(s)) return 'Perfect Edition';
  if (/deluxe/.test(s)) return 'Deluxe';
  return '';
}
function roman(r) { const v = { i: 1, v: 5, x: 10, l: 50, c: 100 }; let n = 0; r = r.toLowerCase(); for (let i = 0; i < r.length; i++) { const a = v[r[i]], b = v[r[i + 1]] || 0; n += a < b ? -a : a; } return n; }
function parseTitle(t) {
  t = String(t || '').trim();
  let m = t.match(/^(.*?)[\s,.:;–—-]*\b(?:t(?:ome)?|vol(?:ume)?|n°|no|#)\.?\s*0*(\d+(?:[.,]\d)?|[ivxlc]{1,6})\b\s*[:.\-–—]?\s*(.*)$/i);
  if (m && m[1].trim()) return { serie: m[1].trim(), tome: /^\d/.test(m[2]) ? num(m[2]) : roman(m[2]), titre: m[3].trim() };
  m = t.match(/^(.*\D)\s+0*(\d{1,3})$/);
  if (m) return { serie: m[1].replace(/[\s,.:;–—-]+$/, '').trim(), tome: num(m[2]), titre: '' };
  return { serie: t, tome: null, titre: '' };
}
const cleanVersion = s => String(s || '').replace(/\b(collector|[ée]dition limit[ée]e|coffret|int[ée]grale|deluxe|perfect edition)\b/ig, '').replace(/[\s(),.:;–—-]+$/, '').replace(/\(\s*\)/g, '').trim();
async function getJSON(url, ms = 8000) { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error(r.status); return await r.json(); } finally { clearTimeout(t); } }
async function getText(url, ms = 8000) { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error(r.status); return await r.text(); } finally { clearTimeout(t); } }

// BnF (catalogue général, format Unimarc)
function parseBnfRecord(rec) {
  const df = tag => [...rec.getElementsByTagNameNS('*', 'datafield')].filter(d => d.getAttribute('tag') === tag);
  const sf = (d, code) => { if (!d) return ''; const s = [...d.getElementsByTagNameNS('*', 'subfield')].find(x => x.getAttribute('code') === code); return s ? s.textContent.trim() : ''; };
  const f200 = df('200')[0], f461 = df('461')[0], f225 = df('225')[0];
  const out = { src: 'BnF' };
  const titre200 = sf(f200, 'a');
  const part = sf(f200, 'h'), partTitle = sf(f200, 'i');
  if (f461 && sf(f461, 't')) { out.serie = sf(f461, 't'); out.tome = num((sf(f461, 'v').match(/\d+(?:[.,]\d)?/) || [])[0]); out.titre = titre200 !== out.serie ? titre200 : partTitle; }
  else if (part) {
    out.serie = titre200; out.titre = partTitle;
    const pn = part.match(/\d+(?:[.,]\d)?/); out.tome = pn ? num(pn[0]) : (/\b([ivxlc]{1,6})\b/i.test(part) ? roman(part.match(/\b([ivxlc]{1,6})\b/i)[1]) : null);
    const e = sf(f200, 'e'); if (e && e.length < 40 && !/\d/.test(e)) out.serieAlt = titre200 + ' : ' + e;
  }
  else if (f225 && sf(f225, 'v') && /\d/.test(sf(f225, 'v')) && !titre200) { out.serie = sf(f225, 'a'); out.tome = num((sf(f225, 'v').match(/\d+/) || [])[0]); }
  else Object.assign(out, parseTitle(titre200));
  out.version = guessVersion([titre200, sf(f200, 'e'), sf(df('010')[0], 'b')].join(' '));
  out._full = [titre200, sf(f200, 'e'), partTitle, sf(f225, 'a')].join(' ');
  const authors = ['700', '701', '702'].flatMap(df).slice(0, 3).map(d => [sf(d, 'b'), sf(d, 'a')].filter(Boolean).join(' ')).filter(Boolean);
  out.auteur = authors.join(', ');
  out.editeur = sf(df('214')[0], 'c') || sf(df('210')[0], 'c');
  const price = sf(df('010')[0], 'd');
  const pm = price.match(/(\d+(?:[.,]\d{1,2})?)\s*(?:EUR|€)/i);
  out.prix = pm ? num(pm[1]) : null;
  out.sortie = ((sf(df('214')[0], 'd') || sf(df('210')[0], 'd')).match(/\d{4}/) || [''])[0];
  out.ean = (sf(df('073')[0], 'a') || sf(df('010')[0], 'a')).replace(/\D/g, '');
  out.serie = cleanVersion((out.serie || '').replace(/\s*\[[^\]]*\]\s*/g, ' ').trim());
  return out;
}
async function bnf(cql, max = 5, start = 1) {
  const url = 'https://catalogue.bnf.fr/api/SRU?version=1.2&operation=searchRetrieve&recordSchema=unimarcXchange&maximumRecords=' + max + '&startRecord=' + start + '&query=' + encodeURIComponent(cql);
  const xml = new DOMParser().parseFromString(await getText(url), 'application/xml');
  return [...xml.getElementsByTagNameNS('*', 'record')].filter(r => r.getElementsByTagNameNS('*', 'datafield').length && !r.getElementsByTagNameNS('*', 'record').length).map(parseBnfRecord);
}
// Google Books
function parseGoogle(v) {
  const i = v.volumeInfo || {}, s = v.saleInfo || {};
  const full = [i.title, i.subtitle].filter(Boolean).join(' - ');
  const p = parseTitle(i.title || '');
  if (p.tome === null && i.subtitle) { const p2 = parseTitle((i.title || '') + ' ' + i.subtitle); if (p2.tome !== null) Object.assign(p, p2); }
  const ean = (i.industryIdentifiers || []).find(x => x.type === 'ISBN_13')?.identifier || '';
  const price = s.listPrice?.currencyCode === 'EUR' ? s.listPrice.amount : (s.retailPrice?.currencyCode === 'EUR' ? s.retailPrice.amount : null);
  const img = i.imageLinks?.thumbnail || i.imageLinks?.smallThumbnail || '';
  const couv = img ? img.replace(/^http:/, 'https:').replace(/&edge=curl/, '') : '';
  return { sortie: i.publishedDate || '', _full: [full, (i.categories || []).join(' ')].join(' '), src: 'Google Books', serie: cleanVersion(p.serie), tome: p.tome, titre: p.titre, auteur: (i.authors || []).join(', '), editeur: i.publisher || '', prix: price ?? null, ean, version: guessVersion(full), couv, _cat: (i.categories || []).join(' ') };
}
async function google(q, max = 10, start = 0) {
  const d = await getJSON('https://www.googleapis.com/books/v1/volumes?country=FR&printType=books&langRestrict=fr&maxResults=' + max + '&startIndex=' + start + '&q=' + encodeURIComponent(q));
  return (d.items || []).map(parseGoogle);
}
async function googlePaged(q, pages = 3) { const out = []; for (let p = 0; p < pages; p++) { const r = await google(q, 40, p * 40); out.push(...r); if (r.length < 40) break; } return out; }
async function bnfPaged(cql, pages = 2) { const out = []; for (let p = 0; p < pages; p++) { const r = await bnf(cql, 50, 1 + p * 50); out.push(...r); if (r.length < 50) break; } return out; }
// Open Library
async function openlib(ean) {
  const d = await getJSON('https://openlibrary.org/api/books?format=json&jscmd=data&bibkeys=ISBN:' + ean);
  const b = d['ISBN:' + ean]; if (!b) return null;
  const p = parseTitle(b.title);
  return { src: 'Open Library', serie: cleanVersion(p.serie), tome: p.tome, titre: b.subtitle || p.titre, auteur: (b.authors || []).map(a => a.name).join(', '), editeur: (b.publishers || []).map(x => x.name).join(', '), prix: null, ean, version: guessVersion(b.title) };
}
function guessType(r) {
  const g = findGroup(r.serie); if (g?.type) return g.type;
  if (MANGA_PUB.test(r.editeur || '') && types().includes('Manga')) return 'Manga';
  if (/juvenile/i.test(r._cat || '') && types().includes('Jeunesse')) return 'Jeunesse';
  return store.get('last-type', types()[0]);
}
function harmonize(r) {
  // aligne sur une série déjà présente dans la collection
  const g = findGroup(r.serie);
  const o = { ...r };
  if (g) { o.serie = g.serie; o.auteur = o.auteur || g.auteur; o.editeur = g.editeur || o.editeur; }
  o.type = guessType(o);
  delete o._cat; delete o._full;
  return o;
}
async function lookupEAN(ean) {
  const merged = {};
  const sources = [];
  const fill = r => { if (!r) return; sources.push(r.src); for (const [k, v] of Object.entries(r)) if (k !== 'src' && (merged[k] === undefined || merged[k] === null || merged[k] === '') && v !== '' && v !== null && v !== undefined) merged[k] = v; };
  const [b, g] = await Promise.allSettled([bnf('bib.isbn all "' + ean + '"', 2), google('isbn:' + ean, 2)]);
  if (b.status === 'fulfilled') fill(b.value[0]);
  if (g.status === 'fulfilled') fill(g.value[0]);
  if (!merged.serie) { try { fill(await openlib(ean)); } catch {} }
  if (!merged.serie) return null;
  merged.ean = ean;
  merged.src = sources.join(' + ');
  return harmonize(merged);
}

/* ================= lot de livres scannés ================= */
const saveLot = () => { if (col) store.set('lot-' + col.id, lot); };
function inCollection(ean) { return items.filter(i => !i.retire && String(i.ean || '') === ean); }
function addToLot(ean) {
  if (lot.some(e => e.ean === ean)) { toast('Déjà dans la liste des livres scannés.'); return false; }
  const e = { lid: Math.random().toString(36).slice(2), ean, status: 'recherche', sel: true, data: { ean } };
  const dup = inCollection(ean);
  if (dup.length) { e.status = 'doublon'; e.sel = false; e.data = { ...dup[0] }; delete e.data.id; }
  lot.unshift(e); saveLot(); renderLot();
  if (e.status === 'recherche') lookupLot(e);
  return e;
}
async function lookupLot(e) {
  let r = null;
  try { r = await lookupEAN(e.ean); } catch {}
  const cur = lot.find(x => x.lid === e.lid); if (!cur) return;
  if (r) { cur.data = { version: 'Normale', ...r, version: r.version || 'Normale' }; cur.status = 'ok'; }
  else { cur.status = navigator.onLine ? 'inconnu' : 'recherche'; cur.sel = false; }
  if (checkConflict(cur)) toast(`Litige : tu as déjà ${lotLabel(cur)} avec un autre code. Choisis quoi faire dans « Livres scannés ».`);
  saveLot(); renderLot();
}
// Litige : même série, même tome, même version… mais un autre code EAN
function conflictFor(e) {
  const d = e.data || {};
  if (e.keep || !d.serie || typeof d.tome !== 'number') return null;
  const g = findGroup(d.serie); if (!g) return null;
  return (g.tomes.get(d.tome) || []).find(it => norm(it.version || 'Normale') === norm(d.version || 'Normale') && String(it.ean || '') !== String(d.ean || '')) || null;
}
function checkConflict(e) {
  if (e.status !== 'ok' && e.status !== 'conflit') return false;
  const c = conflictFor(e);
  if (c) { const was = e.status; e.status = 'conflit'; e.sel = false; e.conflictId = c.id; return was !== 'conflit'; }
  if (e.status === 'conflit') { e.status = 'ok'; e.sel = true; delete e.conflictId; }
  return false;
}
function refreshDuplicates() {
  let ch = false;
  for (const e of lot) {
    if (e.status !== 'doublon' && inCollection(e.ean).length && !e.saved) { e.status = 'doublon'; e.sel = false; ch = true; continue; }
    const before = e.status + (e.conflictId || '');
    checkConflict(e);
    if (before !== e.status + (e.conflictId || '')) ch = true;
  }
  if (ch) { saveLot(); renderLot(); }
}
function lotLabel(e) {
  const d = e.data || {};
  if (!d.serie) return e.status === 'recherche' ? 'Recherche en cours…' : 'Livre non trouvé — clique pour compléter';
  return `${d.serie}${typeof d.tome === 'number' ? ' — T' + d.tome : ''}`;
}
function renderLot() {
  $('#lot').hidden = !lot.length;
  if (!lot.length) return;
  const ready = lot.filter(e => e.sel && e.data?.serie && e.status !== 'recherche' && e.status !== 'conflit').length;
  $('#lot-h').textContent = `Livres scannés (${lot.length})`;
  $('#lot-save').textContent = ready ? `Tout ajouter (${ready})` : 'Tout ajouter';
  $('#lot-save').disabled = !ready;
  const TAG = { recherche: ['wait', 'Recherche'], ok: ['ok', 'Trouvé'], inconnu: ['no', 'À compléter'], doublon: ['dup', 'Déjà possédé'], conflit: ['no', 'Litige'] };
  $('#lot-list').innerHTML = lot.map(e => {
    const d = e.data || {}, [cls, txt] = TAG[e.status] || TAG.inconnu;
    const sub = [d.version && d.version !== 'Normale' ? d.version : '', euro(d.prix), d.editeur, e.ean].filter(Boolean).join(' · ');
    if (e.status === 'conflit') {
      const old = items.find(i => i.id === e.conflictId) || {};
      const oldTxt = [old.version || 'Normale', old.ean ? 'code ' + old.ean : 'sans code', euro(old.prix), old.ajout ? 'ajouté le ' + new Date(old.ajout).toLocaleDateString('fr-FR') : ''].filter(Boolean).join(' · ');
      return `<div class="lrow conflict"><span class="warn" aria-hidden="true">!</span>
        <div><div class="t"><span class="tag ${cls}">${txt}</span>${esc(lotLabel(e))}</div>
        <div class="s"><b>Scanné :</b> ${esc(sub)}</div><div class="s"><b>Déjà dans ta collection :</b> ${esc(oldTxt)}</div>
        <div class="s">${old.ean ? 'Les deux codes sont différents : ce n’est pas la même édition.' : 'Le tome de ta collection n’a pas de code.'}</div></div>
        <div class="lbtn" style="flex-wrap:wrap"><button class="btn main" type="button" data-lrep="${e.lid}" title="Le tome de ta collection avait de mauvaises infos">${old.ean ? 'Remplacer l’ancienne fiche' : 'Compléter l’ancienne fiche'}</button><button class="btn ghost" type="button" data-lkeep="${e.lid}" title="Tu as vraiment 2 exemplaires ou 2 éditions">Garder les deux</button><button class="btn ghost" type="button" data-ledit="${e.lid}">Autre version…</button><button class="btn ghost" type="button" data-ldel="${e.lid}" aria-label="Ignorer ce scan">✕</button></div></div>`;
    }
    return `<div class="lrow"><input type="checkbox" data-sel="${e.lid}" ${e.sel ? 'checked' : ''} aria-label="Ajouter ce livre">
      <div><div class="t"><span class="tag ${cls}">${txt}</span>${esc(lotLabel(e))}</div><div class="s">${esc(sub)}${d.src ? ' · source : ' + esc(d.src) : ''}</div></div>
      <div class="lbtn"><button class="btn ghost" type="button" data-ledit="${e.lid}">Modifier</button><button class="btn ghost" type="button" data-ldel="${e.lid}" aria-label="Retirer de la liste">✕</button></div></div>`;
  }).join('');
}
$('#lot-list').addEventListener('click', e => {
  const s = e.target.closest('[data-sel]');
  if (s) { const x = lot.find(l => l.lid === s.dataset.sel); if (x) { x.sel = s.checked; saveLot(); renderLot(); } return; }
  const ed = e.target.closest('[data-ledit]');
  if (ed) { const x = lot.find(l => l.lid === ed.dataset.ledit); if (x) openForm({ ...x.data }, { mode: 'lot', lid: x.lid }, x.status === 'doublon' ? 'Tu as déjà ce livre. Si tu en as un autre exemplaire (ou une autre version), modifie la fiche puis enregistre.' : (x.data?.src ? 'Infos trouvées via ' + x.data.src + ' : vérifie-les.' : 'Livre non trouvé dans les bases : complète la fiche.')); return; }
  const dl = e.target.closest('[data-ldel]');
  if (dl) { lot = lot.filter(l => l.lid !== dl.dataset.ldel); saveLot(); renderLot(); return; }
  const rp = e.target.closest('[data-lrep]');
  if (rp) {
    const x = lot.find(l => l.lid === rp.dataset.lrep), old = x && items.find(i => i.id === x.conflictId);
    if (!x || !old) return;
    const d = x.data || {};
    // on garde ce qui t'est propre (notes, photo, date d'ajout) et on remplace l'identité du livre par celle du scan
    const fixed = cleanItem({ ...old, ean: d.ean || x.ean, prix: d.prix ?? old.prix, titre: d.titre || old.titre, auteur: old.auteur || d.auteur, editeur: old.editeur || d.editeur, couv: /^data:/.test(old.couv || '') ? old.couv : '' });
    setDoc(doc(itemsRef(), old.id), { ...fixed, ajout: old.ajout || Date.now(), par: old.par || me.email, maj: Date.now() }).catch(err => toast('Erreur d’enregistrement (' + err.code + ').'));
    lot = lot.filter(l => l !== x); saveLot(); renderLot();
    toast(`${lotLabel(x)} corrigé avec le code scanné (${d.ean || x.ean}).`);
    return;
  }
  const kp = e.target.closest('[data-lkeep]');
  if (kp) { const x = lot.find(l => l.lid === kp.dataset.lkeep); if (x) { x.keep = true; x.status = 'ok'; x.sel = true; delete x.conflictId; saveLot(); renderLot(); toast('Ce scan sera ajouté comme exemplaire supplémentaire avec « Tout ajouter ».'); } }
});
let clearArm = null;
$('#lot-clear').addEventListener('click', () => {
  const b = $('#lot-clear');
  if (!b.classList.contains('armed')) { b.classList.add('armed', 'danger'); b.textContent = 'Confirmer'; clearTimeout(clearArm); clearArm = setTimeout(() => { b.classList.remove('armed', 'danger'); b.textContent = 'Vider'; }, 4000); return; }
  b.classList.remove('armed', 'danger'); b.textContent = 'Vider';
  lot = []; saveLot(); renderLot();
});
function cleanItem(d) {
  const yes = v => v === true || /^(oui|1|true|x|vrai)$/i.test(String(v ?? '').trim());
  const prete = yes(d.prete), retire = String(d.retire || '').trim();
  return {
    lu: yes(d.lu), prete, pretA: prete ? String(d.pretA || '').trim() : '', pretLe: prete ? (d.pretLe || today()) : '',
    retire, retireLe: retire ? (d.retireLe || today()) : '',
    serie: String(d.serie || '').trim(), tome: typeof d.tome === 'number' ? d.tome : num(d.tome), version: String(d.version || '').trim() || 'Normale',
    titre: String(d.titre || '').trim(), auteur: String(d.auteur || '').trim(), editeur: String(d.editeur || '').trim(), type: String(d.type || types()[0]).trim(),
    prix: typeof d.prix === 'number' ? d.prix : num(d.prix), ean: String(d.ean || '').replace(/\D/g, ''), notes: String(d.notes || '').trim(),
    couv: (c => (/^https:\/\//.test(c) && c.length < 2000) || (/^data:image\//.test(c) && c.length < 300000) ? c : '')(String(d.couv || ''))
  };
}
$('#lot-save').addEventListener('click', async () => {
  const ready = lot.filter(e => e.sel && e.data?.serie && e.status !== 'recherche');
  if (!ready.length) return;
  const b = $('#lot-save'); b.disabled = true;
  try {
    for (let i = 0; i < ready.length; i += 400) {
      const batch = writeBatch(fs);
      for (const e of ready.slice(i, i + 400)) batch.set(doc(itemsRef()), { ...cleanItem(e.data), ajout: Date.now(), maj: Date.now(), par: me.email });
      batch.commit().catch(err => toast('Erreur d’enregistrement (' + err.code + ').'));
    }
    const ids = new Set(ready.map(e => e.lid));
    lot = lot.filter(e => !ids.has(e.lid)); saveLot(); renderLot();
    toast(`${ready.length} livre${ready.length > 1 ? 's' : ''} ajouté${ready.length > 1 ? 's' : ''} à la collection.`);
  } finally { b.disabled = false; renderLot(); }
});

/* ================= fiche livre ================= */
const F = ['serie', 'tome', 'version', 'titre', 'auteur', 'editeur', 'type', 'prix', 'ean', 'notes', 'couv'];
function showFormCover() { const c = $('#f-couv').value, e = $('#f-ean').value.replace(/\D/g, ''); $('#f-cv').innerHTML = coverHtml(/^data:/.test(c) ? [c, ...eanCovers(e)] : [...eanCovers(e), c], 'Aucune'); $('#f-cv-del').hidden = !$('#f-couv').value; }
$('#f-cv-btn').addEventListener('click', () => $('#f-cv-file').click());
$('#f-cv-file').addEventListener('change', async () => {
  const f = $('#f-cv-file').files[0]; $('#f-cv-file').value = ''; if (!f) return;
  try {
    const bmp = await createImageBitmap(f);
    const sc = Math.min(1, 320 / bmp.width), c = document.createElement('canvas');
    c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    $('#f-couv').value = c.toDataURL('image/jpeg', 0.75); showFormCover();
  } catch { $('#f-note').textContent = 'Impossible de lire cette photo.'; }
});
$('#f-cv-del').addEventListener('click', () => { $('#f-couv').value = ''; showFormCover(); });
$('#f-ean').addEventListener('change', showFormCover);
$('#f-ean-go').addEventListener('click', async () => {
  const ean = $('#f-ean').value.replace(/\D/g, '');
  if (!/^\d{8,13}$/.test(ean)) { $('#f-note').textContent = 'Saisis d’abord un code EAN valide (13 chiffres, sous le code-barres).'; return; }
  const b = $('#f-ean-go'); b.disabled = true; b.textContent = 'Recherche…';
  try {
    const r = await lookupEAN(ean);
    if (!r) { $('#f-note').textContent = 'Aucune fiche trouvée pour ce code. Complète à la main.'; return; }
    for (const k of ['serie', 'tome', 'titre', 'auteur', 'editeur', 'prix']) if (r[k] !== null && r[k] !== undefined && r[k] !== '') $('#f-' + k).value = k === 'prix' ? String(r.prix).replace('.', ',') : r[k];
    if (r.version) $('#f-version').value = r.version;
    if (!/^data:/.test($('#f-couv').value)) $('#f-couv').value = r.couv || '';
    showFormCover();
    $('#f-note').textContent = 'Fiche remplie à partir du code ' + ean + ' (' + r.src + ') : vérifie avant d’enregistrer.';
  } catch { $('#f-note').textContent = 'Recherche impossible (réseau ?).'; }
  finally { b.disabled = false; b.textContent = 'Remplir depuis ce code'; }
});
function openForm(o = {}, ctx = { mode: 'new' }, note = '') {
  form = { mode: ctx.mode, id: ctx.id || null, lid: ctx.lid || null };
  renderTypes();
  for (const k of F) $('#f-' + k).value = (k === 'prix' && typeof o.prix === 'number') ? String(o.prix).replace('.', ',') : (o[k] ?? '');
  if (!o.type) $('#f-type').value = store.get('last-type', types()[0]);
  if (o.type && ![...$('#f-type').options].some(op => op.value === o.type)) { $('#f-type').insertAdjacentHTML('beforeend', `<option>${esc(o.type)}</option>`); $('#f-type').value = o.type; }
  $('#f-lu').checked = !!o.lu; $('#f-prete').checked = !!o.prete; $('#f-pretA').value = o.pretA || '';
  $('#f-retire').innerHTML = `<option value="">Non, je l'ai</option>` + [...new Set([...RETRAITS, o.retire].filter(Boolean))].map(r => `<option ${r === o.retire ? 'selected' : ''}>${esc(r)}</option>`).join('');
  $('#f-pret-l').hidden = !o.prete;
  $('#f-suivi-info').textContent = [o.prete && o.pretLe ? `Prêté le ${frDate(o.pretLe)}${o.pretA ? ' à ' + o.pretA : ''}.` : '', o.retire && o.retireLe ? `Retiré le ${frDate(o.retireLe)} (${o.retire}).` : ''].filter(Boolean).join(' ');
  showFormCover();
  $('#f-h').textContent = { new: 'Nouveau livre', edit: 'Modifier ce livre', lot: 'Livre scanné' }[form.mode];
  $('#f-save').textContent = form.mode === 'lot' ? 'Ajouter à la collection' : 'Enregistrer';
  $('#f-note').textContent = note;
  const del = $('#f-del'); del.hidden = form.mode === 'new'; del.textContent = form.mode === 'lot' ? 'Retirer de la liste' : 'Supprimer'; del.classList.remove('armed');
  // fiche précédente / suivante dans la série
  const cur = form.mode === 'edit' ? items.find(i => i.id === form.id) : null;
  const sib = cur ? siblings(cur) : [], idx = cur ? sib.findIndex(x => x.id === cur.id) : -1;
  $('#f-nav').hidden = !cur || sib.length < 2;
  $('#f-prev').disabled = idx <= 0; $('#f-next').disabled = idx < 0 || idx >= sib.length - 1;
  $('#f-pos').textContent = cur ? `${idx + 1} / ${sib.length}` : '';
  $('#f-addver').hidden = form.mode !== 'edit';
  form.sig = formSig();
  if (!$('#dlg').open) $('#dlg').showModal();
  setTimeout(() => $(form.mode === 'edit' ? '#f-version' : (o.serie ? '#f-tome' : '#f-serie')).focus(), 30);
}
function seriesAutofill() {
  const g = findGroup($('#f-serie').value); if (!g) return;
  if (norm(g.serie) !== norm($('#f-serie').value)) { $('#f-note').textContent = `Nom rapproché de la série existante « ${g.serie} » (« ${$('#f-serie').value} » tapé). Si ce n’est pas la même série, corrige le nom.`; $('#f-serie').value = g.serie; }
  if ($('#f-prix').value === '' && g.prix) $('#f-prix').value = String(g.prix).replace('.', ',');
  if (!$('#f-auteur').value) $('#f-auteur').value = g.auteur || '';
  if (!$('#f-editeur').value) $('#f-editeur').value = g.editeur || '';
  if (g.type) $('#f-type').value = g.type;
  if (form.mode === 'new' && $('#f-tome').value === '') $('#f-tome').value = g.next;
}
$('#f-serie').addEventListener('change', seriesAutofill);
$('#f-prete').addEventListener('change', () => { $('#f-pret-l').hidden = !$('#f-prete').checked; if ($('#f-prete').checked) $('#f-pretA').focus(); });
$('#f-cancel').addEventListener('click', () => $('#dlg').close());
function formSig() { return JSON.stringify([...F.map(k => $('#f-' + k).value), $('#f-lu').checked, $('#f-prete').checked, $('#f-pretA').value, $('#f-retire').value]); }
// enregistre la fiche ouverte ; renvoie le livre enregistré, ou null si la fiche est incomplète
function saveForm() {
  const raw = {}; for (const k of F) raw[k] = $('#f-' + k).value;
  const prevIt = form.mode === 'edit' ? (items.find(i => i.id === form.id) || {}) : {};
  raw.lu = $('#f-lu').checked; raw.prete = $('#f-prete').checked; raw.pretA = $('#f-pretA').value; raw.retire = $('#f-retire').value;
  raw.pretLe = prevIt.prete ? prevIt.pretLe : ''; raw.retireLe = prevIt.retire === raw.retire ? prevIt.retireLe : '';
  const o = cleanItem(raw);
  if (!o.serie) { $('#f-serie').focus(); return null; }
  store.set('last-type', o.type);
  {
    if (form.mode === 'edit') {
      const old = items.find(i => i.id === form.id) || {};
      setDoc(doc(itemsRef(), form.id), { ...o, ajout: old.ajout || Date.now(), par: old.par || me.email, maj: Date.now() }).catch(err => toast('Erreur d’enregistrement (' + err.code + ').'));
    } else {
      setDoc(doc(itemsRef()), { ...o, ajout: Date.now(), maj: Date.now(), par: me.email }).catch(err => toast('Erreur d’enregistrement (' + err.code + ').'));
      if (form.mode === 'lot') { lot = lot.filter(l => l.lid !== form.lid); saveLot(); renderLot(); }
    }
  }
  return o;
}
const savedMsg = o => `Enregistré : ${o.serie}${o.tome !== null ? ' — T' + o.tome : ''} · ${o.version}`;
$('#form').addEventListener('submit', e => {
  e.preventDefault();
  const o = saveForm(); if (!o) return;
  $('#dlg').close(); toast(savedMsg(o));
  $('#q').value = ''; search = ''; render();
});
// les fiches de la même série, dans l'ordre des tomes
function siblings(it) {
  return items.filter(i => norm(i.serie) === norm(it.serie)).sort((a, b) => (a.tome ?? 1e9) - (b.tome ?? 1e9) || (isSpecial(a.version) ? 1 : 0) - (isSpecial(b.version) ? 1 : 0) || String(a.version).localeCompare(String(b.version)) || (a.retire ? 1 : 0) - (b.retire ? 1 : 0));
}
function formNav(dir) {
  if (form.mode !== 'edit') return;
  const cur = items.find(i => i.id === form.id); if (!cur) return;
  const sib = siblings(cur), i = sib.findIndex(x => x.id === cur.id), next = sib[i + dir];
  if (!next) return;
  let msg = '';
  if (formSig() !== form.sig) { const o = saveForm(); if (!o) return; msg = savedMsg(o) + '. '; }
  openForm(next, { mode: 'edit', id: next.id }, msg ? msg.trim() : '');
}
$('#f-prev').addEventListener('click', () => formNav(-1));
$('#f-addver').addEventListener('click', () => {
  const cur = items.find(i => i.id === form.id); if (!cur) return;
  if (formSig() !== form.sig && !saveForm()) return;
  const g = findGroup(cur.serie);
  const c = (g?.cat?.tomes || []).find(x => x.t === cur.tome);
  openForm({ serie: cur.serie, tome: cur.tome, auteur: cur.auteur, editeur: cur.editeur, type: cur.type, titre: cur.titre, version: '' }, { mode: 'new' },
    `Nouvelle version du T${cur.tome ?? '—'} : choisis-la (Collector, Relié…), puis renseigne son prix et son code EAN.` + (c?.autres?.length ? ' Connues : ' + c.autres.join(', ') + '.' : ''));
  setTimeout(() => $('#f-version').focus(), 40);
});
$('#f-next').addEventListener('click', () => formNav(1));
let delArm = null;
$('#f-del').addEventListener('click', async () => {
  const b = $('#f-del');
  if (form.mode === 'lot') { lot = lot.filter(l => l.lid !== form.lid); saveLot(); renderLot(); $('#dlg').close(); return; }
  if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = 'Confirmer la suppression'; clearTimeout(delArm); delArm = setTimeout(() => { b.classList.remove('armed'); b.textContent = 'Supprimer'; }, 4000); return; }
  deleteDoc(doc(itemsRef(), form.id)).catch(err => toast('Suppression impossible (' + err.code + ').'));
  $('#dlg').close(); toast('Livre supprimé de la collection.');
});

/* ================= barre : scannette / titre ================= */
let resCache = [];
let resGroups = [];
async function titleSearch(text) {
  $('#results').hidden = false;
  $('#res-h').textContent = `Recherche « ${text} »…`;
  $('#res-list').innerHTML = '';
  // les bases cherchent des mots entiers : le dernier mot tapé est peut-être incomplet (« chroni »)
  const words = norm(text).split(' ').filter(Boolean);
  const last = /\s$/.test(text) ? '' : words[words.length - 1] || '';
  const full = last ? words.slice(0, -1) : words;
  const tries = [
    bnf('bib.title all "' + [...full, last ? last + '*' : ''].join(' ').trim() + '"', 20),
    google(words.map(w => 'intitle:' + w).join(' '), 30)
  ];
  if (last && full.length) tries.push(google(full.map(w => 'intitle:' + w).join(' '), 40));
  if (last && last.length >= 3) tries.push(bnf('bib.title all "' + full.join(' ') + '"', 30));
  const res = await Promise.allSettled(tries);
  const all = res.flatMap(r => r.status === 'fulfilled' ? r.value : []);
  const seen = new Set();
  let raw = all.filter(r => r.serie && !(r.ean && seen.has(r.ean)) && (r.ean ? seen.add(r.ean) : true));
  // garde en priorité les livres dont un mot commence par le mot incomplet
  if (last) { const keep = raw.filter(r => norm([r.serie, r.serieAlt, r.titre, r._full].join(' ')).split(' ').some(w => w.startsWith(last))); if (keep.length) raw = keep; }
  if (!raw.length && res.every(r => r.status === 'rejected')) { $('#res-h').textContent = 'Recherche impossible (réseau ?)'; return; }
  // rien trouvé : un mot contient peut-être une faute → on relance sans chacun des mots, puis on garde ce qui ressemble
  let approx = false;
  const fz = r => fuzzyScore(text, [r.serie, r.serieAlt, r.titre, r._full].join(' '));
  if (!raw.length) {
    const sig = words.filter(w => !STOP.has(w));
    if (sig.length >= 2) {
      $('#res-h').textContent = `Recherche élargie pour « ${text} »…`;
      const more = await Promise.allSettled(sig.slice(0, 4).map(skip => google(sig.filter(w => w !== skip).map(w => 'intitle:' + w).join(' '), 40)));
      const seen2 = new Set();
      raw = more.flatMap(r => r.status === 'fulfilled' ? r.value : []).filter(r => r.serie && !(r.ean && seen2.has(r.ean)) && (r.ean ? seen2.add(r.ean) : true)).filter(r => fz(r) >= 0.6);
      approx = raw.length > 0;
    }
  }
  raw.sort((a, b) => fz(b) - fz(a));
  { const good = raw.filter(r => fz(r) >= 0.5); if (good.length) raw = good; } // écarte ce qui ne ressemble qu'à un seul mot sur plusieurs
  resCache = raw.map(r => ({ ...harmonize(r), serieAlt: r.serieAlt }));
  // regroupe les livres par série
  const names = new Set(resCache.map(r => norm(r.serie)));
  const gm = new Map();
  for (const r of resCache) {
    let k = norm(r.serie);
    if (r.serieAlt && names.has(norm(r.serieAlt))) k = norm(r.serieAlt);
    const sim = [...gm.keys()].find(x => similar(x, k)); if (sim) k = sim;
    if (!gm.has(k)) gm.set(k, []);
    gm.get(k).push(r);
  }
  resGroups = [...gm.entries()].map(([k, rs]) => {
    const own = rs.filter(r => norm(r.serie) === k);
    const tomes = new Set(rs.filter(r => typeof r.tome === 'number').map(r => r.tome));
    return { key: k, rs, serie: mostCommon((own.length ? own : rs).map(r => r.serie)) || rs[0].serie, editeur: mostCommon(rs.map(r => r.editeur)), auteur: mostCommon(rs.map(r => r.auteur)), type: mostCommon(rs.map(r => r.type)), n: tomes.size, first: rs.filter(r => r.ean).sort((a, b) => (a.tome ?? 999) - (b.tome ?? 999))[0] };
  }).filter(x => x.n > 0).sort((a, b) => b.n - a.n || b.rs.length - a.rs.length);
  rememberSeries(resGroups.map(x => x.serie));
  render();
  $('#res-h').textContent = resCache.length ? `${approx ? 'Résultats approchants' : 'Résultats'} pour « ${text} »` : `Rien trouvé pour « ${text} »`;
  const dym = didYouMean(text);
  const dymHtml = dym && !resGroups.some(x => norm(x.serie) === norm(dym)) ? `<button type="button" class="res dym" data-dym="${esc(dym)}">Tu voulais dire <b>${esc(dym)}</b> ?</button>` : '';
  const gHtml = resGroups.map((x, i) => {
    const mine = findGroup(x.serie);
    return `<div class="lrow" style="grid-template-columns:56px minmax(0,1fr) auto">${coverHtml([...eanCovers(x.first?.ean), x.first?.couv], x.serie.slice(0, 2), 'cv mini')}
      <div><div class="t">${esc(x.serie)}</div><div class="s">${esc([x.editeur, x.auteur, x.n + ' tome' + (x.n > 1 ? 's' : '') + ' dans ces résultats'].filter(Boolean).join(' · '))}</div></div>
      <div class="lbtn"><button class="btn ${mine ? 'ghost' : 'main'}" type="button" data-grp="${i}">${mine ? 'Ouvrir ma série' : 'Voir les tomes'}</button></div></div>`;
  }).join('');
  const bHtml = resCache.map((r, i) => `<button type="button" class="res" data-res="${i}"><b>${esc(r.serie)}${typeof r.tome === 'number' ? ' — T' + esc(r.tome) : ''}</b>${r.version && r.version !== 'Normale' ? ' · ' + esc(r.version) : ''}<br><span class="muted" style="font-size:14px">${esc([r.titre, r.auteur, r.editeur, euro(r.prix), r.ean, r.src].filter(Boolean).join(' · '))}</span></button>`).join('');
  $('#res-list').innerHTML = dymHtml + (gHtml ? `<p class="res-sec">Séries trouvées</p>${gHtml}` : '') + (bHtml ? `<p class="res-sec">Livres un par un</p>${bHtml}` : '')
    || `<p style="padding:12px 16px;margin:0" class="muted">Essaie avec moins de mots, ou crée la fiche à la main.</p>`;
}
$('#res-list').addEventListener('click', e => {
  const dy = e.target.closest('[data-dym]');
  if (dy) { const n = dy.dataset.dym; $('#q').value = n; search = n; render(); const g = findGroup(n); if (g) { $('#results').hidden = true; location.hash = 'serie-' + g.slug; } else titleSearch(n); return; }
  const gb = e.target.closest('[data-grp]');
  if (gb) { const x = resGroups[+gb.dataset.grp]; if (x) openPreview({ serie: x.serie, editeur: x.editeur, auteur: x.auteur, type: x.type }, x.rs); return; }
  const b = e.target.closest('[data-res]'); if (!b) return;
  const r = resCache[+b.dataset.res];
  const dup = r.ean && inCollection(r.ean).length;
  const { serieAlt, ...clean } = r;
  openForm({ version: 'Normale', ...clean, version: r.version || 'Normale' }, { mode: 'new' }, (dup ? 'Attention : ce code EAN est déjà dans ta collection. ' : '') + 'Infos trouvées via ' + r.src + ' : vérifie-les avant d’enregistrer.');
});
$('#res-close').addEventListener('click', () => { $('#results').hidden = true; });
$('#res-manual').addEventListener('click', () => { const v = $('#q').value.trim(); const g = findGroup(v); openForm(g ? { serie: g.serie, auteur: g.auteur, editeur: g.editeur, type: g.type, tome: g.next } : { serie: v }); });

$('#bar').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('#q').value.trim(); if (!v) return;
  const d = v.replace(/[\s-]/g, '');
  if (/^\d{8,13}$/.test(d)) { $('#q').value = ''; search = ''; render(); const r = addToLot(d); if (r && r.status === 'doublon') toast('Déjà dans ta collection : ' + lotLabel(r) + ' (' + (r.data.version || 'Normale') + ')'); return; }
  const exact = groups().find(g => g.key === norm(v));
  if (exact) { $('#q').value = ''; search = ''; location.hash = 'serie-' + exact.slug; return; }
  titleSearch(v);
});
let typeT = null;
$('#q').addEventListener('input', () => {
  const v = $('#q').value; search = /^\d[\d\s-]*$/.test(v.trim()) ? '' : v;
  if (search.trim() && !onList()) { history.pushState(null, '', '#series'); window.scrollTo(0, 0); }
  // on attend une courte pause dans la frappe avant de refaire la liste
  clearTimeout(typeT);
  if (!search.trim()) render(); else typeT = setTimeout(render, 120); // vider la recherche : liste complète tout de suite
});
$('#new-btn').addEventListener('click', () => openForm({}));
$('#types').addEventListener('click', e => { const b = e.target.closest('[data-type]'); if (!b) return; filterType = b.dataset.type; render(); });
// déplace la liste des tomes d'une série vers son nouveau nom (et la fusionne si la série d'arrivée en a déjà une)
// réserve une adresse de série quelques secondes, le temps que les écritures arrivent
function holdSlug(sl) { if (justCreated.has(sl)) return; justCreated.add(sl); setTimeout(() => { justCreated.delete(sl); render(); }, 8000); }
async function moveCatalogue(fromSlug, toSlug, serie) {
  if (!fromSlug || !toSlug || fromSlug === toSlug) return;
  const a = cats.get(fromSlug); if (!a) return;
  const b = cats.get(toSlug);
  const byT = new Map((a.tomes || []).map(x => [x.t, x]));
  for (const x of b?.tomes || []) { const old = byT.get(x.t); byT.set(x.t, old ? { ...old, ...Object.fromEntries(Object.entries(x).filter(([, v]) => v !== '' && v !== null && v !== undefined)) } : x); }
  const merged = { ...a, ...(b || {}), serie, tomes: [...byT.values()].sort((x, y) => (x.t ?? 1e9) - (y.t ?? 1e9)), maj: Math.max(a.maj || 0, b?.maj || 0) };
  if (a.suivie || b?.suivie) merged.suivie = true;
  if (a.achatsMasque || b?.achatsMasque) merged.achatsMasque = true;
  holdSlug(toSlug); // évite de relancer une recherche des tomes pendant le déplacement
  const bt = writeBatch(fs);
  bt.set(doc(fs, 'collections', col.id, 'catalogue', toSlug), merged);
  bt.delete(doc(fs, 'collections', col.id, 'catalogue', fromSlug));
  await bt.commit().catch(err => toast('Liste des tomes non déplacée (' + err.code + ').'));
}
async function renameSeries(fromKey, fields) {
  const g = groups().find(x => x.key === fromKey); if (!g) return 0;
  for (let i = 0; i < g.all.length; i += 400) {
    const b = writeBatch(fs);
    for (const it of g.all.slice(i, i + 400)) b.update(doc(itemsRef(), it.id), { ...fields, maj: Date.now() });
    b.commit().catch(err => toast('Erreur de modification (' + err.code + ').'));
  }
  return g.all.length;
}
$('#dups-list').addEventListener('click', async e => {
  const m = e.target.closest('[data-merge]');
  if (m) {
    const into = groups().find(x => x.key === m.dataset.into); if (!into) return;
    const from = groups().find(x => x.key === m.dataset.merge);
    if (from) moveCatalogue(from.slug, into.slug, into.serie);
    const n = await renameSeries(m.dataset.merge, { serie: into.serie, ...(into.auteur ? { auteur: into.auteur } : {}), ...(into.editeur ? { editeur: into.editeur } : {}), type: into.type });
    toast(`${n} livre${n > 1 ? 's' : ''} déplacé${n > 1 ? 's' : ''} dans « ${into.serie} ».`);
    return;
  }
  const ig = e.target.closest('[data-ign]');
  if (ig) { const k = 'ign-' + col.id; store.set(k, [...store.get(k, []), ig.dataset.ign]); render(); }
});
let serieKey = null;
function openSerie(key) {
  const g = groups().find(x => x.key === key); if (!g) return;
  serieKey = key;
  $('#sr-serie').value = g.serie; $('#sr-auteur').value = g.auteur || ''; $('#sr-editeur').value = g.editeur || '';
  $('#sr-type').innerHTML = [...new Set([...types(), g.type])].filter(Boolean).map(t => `<option>${esc(t)}</option>`).join(''); $('#sr-type').value = g.type;
  $('#sr-note').textContent = `Les changements s’appliquent aux ${g.all.length} livre${g.all.length > 1 ? 's' : ''} de la série${g.retired.length ? ' (retirés compris)' : ''}. Si tu mets le nom d’une autre série, les deux seront fusionnées.`;
  const d = $('#sr-del'); d.classList.remove('armed'); d.textContent = 'Supprimer toute la série';
  $('#serie-dlg').showModal();
}
$('#sr-cancel').addEventListener('click', () => $('#serie-dlg').close());
$('#sr-form').addEventListener('submit', async e => {
  e.preventDefault();
  const serie = $('#sr-serie').value.trim(); if (!serie) return;
  const cur = groups().find(x => x.key === serieKey);
  if (cur && !cur.all.length) {
    const nslug = slug(norm(serie));
    setDoc(doc(fs, 'collections', col.id, 'catalogue', nslug), { ...(cur.cat || {}), serie, auteur: $('#sr-auteur').value.trim(), editeur: $('#sr-editeur').value.trim(), type: $('#sr-type').value, suivie: true }).catch(err => toast('Erreur (' + err.code + ').'));
    if (nslug !== cur.slug) { justCreated.add(nslug); deleteDoc(doc(fs, 'collections', col.id, 'catalogue', cur.slug)).catch(() => {}); history.replaceState(null, '', '#serie-' + nslug); }
    $('#serie-dlg').close(); toast('Série modifiée.'); render(); return;
  }
  const target = findGroup(serie, false);
  const finalSerie = target && target.key !== serieKey ? target.serie : serie, newSlug = slug(norm(finalSerie));
  // on reste sur la page de la série, sous sa nouvelle adresse
  if (currentSlug() && cur && newSlug !== cur.slug) { holdSlug(newSlug); history.replaceState(null, '', '#serie-' + newSlug); }
  if (cur) moveCatalogue(cur.slug, newSlug, finalSerie);
  const n = await renameSeries(serieKey, { serie: target && target.key !== serieKey ? target.serie : serie, auteur: $('#sr-auteur').value.trim(), editeur: $('#sr-editeur').value.trim(), type: $('#sr-type').value });
  $('#serie-dlg').close();
  toast(target && target.key !== serieKey ? `Séries fusionnées dans « ${target.serie} » (${n} livre${n > 1 ? 's' : ''} déplacé${n > 1 ? 's' : ''}).` : `Série modifiée (${n} livre${n > 1 ? 's' : ''}).`);
});
let srArm = null;
$('#sr-del').addEventListener('click', () => {
  const b = $('#sr-del'), g = groups().find(x => x.key === serieKey); if (!g) return;
  if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = g.all.length ? `Confirmer : supprimer ${g.all.length} fiche${g.all.length > 1 ? 's' : ''}` : 'Confirmer : retirer cette série'; clearTimeout(srArm); srArm = setTimeout(() => { b.classList.remove('armed'); b.textContent = 'Supprimer toute la série'; }, 5000); return; }
  for (let i = 0; i < g.all.length; i += 400) { const bt = writeBatch(fs); for (const it of g.all.slice(i, i + 400)) bt.delete(doc(itemsRef(), it.id)); bt.commit().catch(err => toast('Suppression impossible (' + err.code + ').')); }
  deleteDoc(doc(fs, 'collections', col.id, 'catalogue', g.slug)).catch(() => {});
  $('#serie-dlg').close(); toast(`Série « ${g.serie} » supprimée.`);
});

/* ================= caméra ================= */
let stream = null, detector = null, camLoop = null, lastCode = '', lastT = 0, camCount = 0, audioCtx = null;
function beep() {
  try { audioCtx = audioCtx || new AudioContext(); const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.frequency.value = 1100; g.gain.value = 0.15; o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + 0.12); } catch {}
  try { navigator.vibrate && navigator.vibrate(80); } catch {}
}
$('#cam-btn').addEventListener('click', async () => {
  if (!('BarcodeDetector' in window)) { toast('Le scan par caméra n’est pas disponible sur ce navigateur. Sur téléphone, ouvre l’appli dans Chrome. Sur ordinateur, utilise la scannette.'); return; }
  try {
    detector = detector || new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a'] });
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  } catch (e) { toast('Accès à la caméra refusé ou impossible. Autorise la caméra pour ce site dans les réglages du navigateur.'); return; }
  camCount = 0; $('#cam-info').textContent = 'Vise le code-barres. Les livres s’ajoutent à la liste.'; $('#cam-last').hidden = true;
  $('#cam').hidden = false;
  const v = $('#video'); v.srcObject = stream; await v.play().catch(() => {});
  const tick = async () => {
    if (!stream) return;
    try {
      if (v.readyState >= 2) {
        const codes = await detector.detect(v);
        const c = codes.map(x => x.rawValue).find(x => /^\d{8,13}$/.test(x));
        if (c && (c !== lastCode || Date.now() - lastT > 3000)) {
          lastCode = c; lastT = Date.now();
          const r = addToLot(c);
          if (r) { camCount++; beep(); }
          const l = $('#cam-last'); l.hidden = false;
          l.textContent = r ? (r.status === 'doublon' ? 'Déjà possédé : ' + lotLabel(r) : 'Ajouté : ' + c) : 'Déjà scanné';
          $('#cam-info').textContent = `${camCount} livre${camCount > 1 ? 's' : ''} scanné${camCount > 1 ? 's' : ''}`;
        }
      }
    } catch {}
    camLoop = setTimeout(tick, 200);
  };
  tick();
});
function closeCam() { clearTimeout(camLoop); if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; $('#cam').hidden = true; }
$('#cam-close').addEventListener('click', closeCam);

/* ================= réglages ================= */
function renderSettings() {
  if (!col) return;
  renderIconSettings();
  $('#st-name').value = col.nom || '';
  // seule la personne qui a créé la collection peut ajouter ou retirer des personnes (règle Firebase)
  const isOwner = col.owner === me.uid;
  $('#st-members').innerHTML = (col.members || []).map(m => `<span class="pill">${esc(m)}${m === me.email.toLowerCase() ? ' (toi)' : isOwner ? `<button type="button" data-unmail="${esc(m)}" aria-label="Retirer ${esc(m)}">×</button>` : ''}</span>`).join('');
  $('#st-mail-line').hidden = !isOwner;
  $('#st-mem-hint').textContent = isOwner ? 'Chaque personne se connecte avec son compte Google. Ajoute son adresse Gmail exacte.' : 'Seule la personne qui a créé cette collection peut ajouter ou retirer des personnes.';
  $('#st-versions').innerHTML = versions().map(v => `<span class="pill">${esc(v)}<button type="button" data-unver="${esc(v)}" aria-label="Retirer la version ${esc(v)}">×</button></span>`).join('');
  $('#st-types').innerHTML = types().map(t => `<span class="pill">${esc(t)}<button type="button" data-untype="${esc(t)}" aria-label="Retirer le type ${esc(t)}">×</button></span>`).join('');
  $('#st-switch').innerHTML = cols.map(c => `<option value="${esc(c.id)}" ${c.id === col.id ? 'selected' : ''}>${esc(c.nom || 'Sans nom')}</option>`).join('');
}
const colRef = () => doc(fs, 'collections', col.id);
const stNote = t => { $('#st-note').textContent = t; };
function showTab(name) {
  for (const b of document.querySelectorAll('#settings .tab')) b.setAttribute('aria-selected', String(b.dataset.tab === name));
  for (const p of document.querySelectorAll('#settings .tabp')) p.hidden = p.dataset.p !== name;
  store.set('st-tab', name); stNote('');
}
document.querySelector('#settings .tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) showTab(b.dataset.tab); });
function renderView() {
  if (!$('#st-view')) return;
  const sz = view.cvsize || 'm', th = view.theme || 'auto';
  $('#st-view').innerHTML = `<div class="sec"><h3>Thème</h3><div class="seg" role="radiogroup" aria-label="Thème">${[['light', 'Clair'], ['dark', 'Sombre'], ['auto', 'Automatique']].map(([k, l]) => `<label class="segi"><input type="radio" name="theme" value="${k}" ${k === th ? 'checked' : ''}> ${l}</label>`).join('')}</div><p class="hintline" style="margin-top:6px">Automatique suit le réglage de ton ordinateur ou de ton téléphone.</p></div><div class="sec"><h3>Taille des couvertures</h3><div class="seg" role="radiogroup" aria-label="Taille des couvertures">${[['s', 'Petites'], ['m', 'Moyennes'], ['l', 'Grandes']].map(([k, l]) => `<label class="segi"><input type="radio" name="cvsz" value="${k}" ${k === sz ? 'checked' : ''}> ${l}</label>`).join('')}</div></div>` + VIEW_OPTS.map(([title, opts]) => `<div class="sec"><h3>${esc(title)}</h3><div class="optgrid">${opts.map(([k, l]) => `<label class="ck"><input type="checkbox" data-view="${k}" ${V(k) ? 'checked' : ''}> ${esc(l)}</label>`).join('')}</div></div>`).join('');
}
let viewT = null;
function saveView() {
  store.set('view-' + me.uid + '-' + col.id, view);
  render();
  clearTimeout(viewT);
  viewT = setTimeout(() => setDoc(doc(fs, 'collections', col.id, 'prefs', me.uid), { view, maj: Date.now() }).catch(() => stNote('Réglage gardé sur cet appareil seulement (enregistrement en ligne impossible).')), 600);
}
$('#st-view').addEventListener('change', e => { if (e.target.name === 'theme') { view = { ...view, theme: e.target.value }; applyTheme(view.theme); saveView(); return; } if (e.target.name === 'cvsz') { view = { ...view, cvsize: e.target.value }; saveView(); return; } const c = e.target.closest('[data-view]'); if (!c) return; view = { ...view, [c.dataset.view]: c.checked }; saveView(); });
$('#st-view-reset').addEventListener('click', () => { view = {}; renderView(); saveView(); stNote('Toutes les informations sont de nouveau affichées.'); });
$('#set-btn').addEventListener('click', () => { renderSettings(); renderView(); showTab(store.get('st-tab', 'col')); $('#settings').showModal(); });
$('#st-close').addEventListener('click', () => $('#settings').close());
$('#st-name-save').addEventListener('click', () => { const n = $('#st-name').value.trim(); if (n) updateDoc(colRef(), { nom: n }).then(() => stNote('Collection renommée.')).catch(e => stNote('Erreur : ' + e.code)); });
$('#st-mail-add').addEventListener('click', () => {
  const m = $('#st-mail').value.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m)) { stNote('Adresse e-mail invalide.'); return; }
  updateDoc(colRef(), { members: arrayUnion(m) }).then(() => { $('#st-mail').value = ''; stNote(m + ' a maintenant accès à cette collection. Elle doit se connecter avec ce compte Google.'); }).catch(e => stNote('Erreur : ' + e.code));
});
$('#st-members').addEventListener('click', e => { const b = e.target.closest('[data-unmail]'); if (b) updateDoc(colRef(), { members: arrayRemove(b.dataset.unmail) }).then(() => stNote(b.dataset.unmail + ' n’a plus accès.')).catch(er => stNote('Erreur : ' + er.code)); });
$('#st-type-add').addEventListener('click', () => { const t = $('#st-type').value.trim(); if (!t) return; if (types().includes(t)) { stNote('Ce type existe déjà.'); return; } updateDoc(colRef(), { types: [...types(), t] }).then(() => { $('#st-type').value = ''; }).catch(e => stNote('Erreur : ' + e.code)); });
$('#st-version-add').addEventListener('click', () => { const v = $('#st-version').value.trim(); if (!v) return; if (versions().some(x => norm(x) === norm(v))) { stNote('Cette version existe déjà.'); return; } updateDoc(colRef(), { versions: [...versions(), v] }).then(() => { $('#st-version').value = ''; }).catch(e => stNote('Erreur : ' + e.code)); });
$('#st-versions').addEventListener('click', e => { const b = e.target.closest('[data-unver]'); if (!b) return; updateDoc(colRef(), { versions: versions().filter(x => x !== b.dataset.unver) }).then(() => stNote(`Version « ${b.dataset.unver} » retirée de la liste (les livres qui l'ont la gardent).`)).catch(er => stNote('Erreur : ' + er.code)); });
$('#st-types').addEventListener('click', e => {
  const b = e.target.closest('[data-untype]'); if (!b) return;
  const t = b.dataset.untype, n = items.filter(i => i.type === t).length;
  updateDoc(colRef(), { types: types().filter(x => x !== t) }).then(() => stNote(n ? `Type « ${t} » retiré de la liste. ${n} livre(s) le gardent : il reste visible dans les filtres tant qu’ils l’utilisent.` : `Type « ${t} » retiré.`)).catch(er => stNote('Erreur : ' + er.code));
});
$('#st-switch').addEventListener('change', () => { const c = cols.find(x => x.id === $('#st-switch').value); if (c) { selectCollection(c); stNote('Collection affichée : ' + c.nom); } });
$('#st-new-col').addEventListener('click', async () => {
  try { const r = await addDoc(collection(fs, 'collections'), { nom: 'Nouvelle collection', owner: me.uid, members: [me.email.toLowerCase()], types: DEFAULT_TYPES, cree: Date.now() }); store.set('col-' + me.uid, r.id); col = null; stNote('Collection créée : renomme-la ci-dessus.'); }
  catch (e) { stNote('Erreur : ' + e.code); }
});
// export CSV
const COLS = ['serie', 'tome', 'version', 'titre', 'auteur', 'editeur', 'type', 'prix', 'ean', 'notes', 'lu', 'prete', 'pretA', 'pretLe', 'retire', 'retireLe'];
$('#st-export').addEventListener('click', () => {
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const csv = '﻿' + [COLS.join(';'), ...items.map(i => COLS.map(c => q(c === 'prix' && typeof i.prix === 'number' ? String(i.prix).replace('.', ',') : (c === 'ean' && i.ean ? '\t' + i.ean : (c === 'lu' || c === 'prete') ? (i[c] ? 'oui' : '') : i[c]))).join(';'))].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const d = new Date(); a.download = `bibliotheque-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.csv`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  stNote(`Sauvegarde téléchargée (${items.length} livres).`);
});
// import CSV
function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const sep = (text.split('\n')[0].match(/;/g) || []).length >= (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}
$('#st-import-show').addEventListener('click', () => { $('#imp').hidden = !$('#imp').hidden; });
$('#imp-file').addEventListener('change', async () => { const f = $('#imp-file').files[0]; if (f) $('#imp-txt').value = await f.text(); });
$('#imp-go').addEventListener('click', async () => {
  const rows = parseCSV($('#imp-txt').value);
  if (rows.length < 2) { stNote('Rien à importer : colle un CSV avec une ligne d’en-tête.'); return; }
  const head = rows[0].map(h => norm(h));
  const idx = k => head.indexOf(norm(k));
  if (idx('serie') < 0) { stNote('Colonne « serie » introuvable dans l’en-tête.'); return; }
  const list = rows.slice(1).map(r => { const o = {}; for (const k of COLS) if (idx(k) >= 0) o[k] = (r[idx(k)] || '').trim(); return cleanItem(o); }).filter(o => o.serie);
  try {
    for (let i = 0; i < list.length; i += 400) { const b = writeBatch(fs); for (const o of list.slice(i, i + 400)) b.set(doc(itemsRef()), { ...o, ajout: Date.now(), maj: Date.now(), par: me.email }); await b.commit(); }
    stNote(`${list.length} livres importés.`); $('#imp-txt').value = ''; $('#imp').hidden = true;
  } catch (e) { stNote('Import interrompu : ' + e.code); }
});

/* ================= appli installable ================= */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
