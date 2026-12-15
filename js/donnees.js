// Connexion Google, collections Firestore, écoute des livres et des listes de tomes, regroupement par série
import { firebaseConfig } from '../firebase-config.js';
import {
  GoogleAuthProvider, addDoc, collection, doc, getAuth, getRedirectResult, initializeApp, initializeFirestore, onAuthStateChanged, onSnapshot, persistentLocalCache, persistentMultipleTabManager, query, signInWithPopup, signInWithRedirect, signOut, where
} from '../firebase.js';
import { S } from './etat.js';
import { syncCollection } from './synchro.js';
import { $, baseName, DEFAULT_TYPES, DEFAULT_VERSIONS, fuzzyScore, pubCompatible, pubKey, isSpecial, isUpcoming, mostCommon, norm, num, show, similar, slug, sortieKey, store, toast } from './outils.js';
import { render, renderTypes } from './liste.js';
import { applyTheme, refreshIcon, watchIcon } from './apparence.js';
import { lookupLot, refreshDuplicates, renderLot } from './scan.js';
import { renderSettings, renderView, watchKeys } from './reglages.js';

/* ================= Firebase ================= */
if (!firebaseConfig || !firebaseConfig.apiKey || firebaseConfig.apiKey.startsWith('COLLE')) {
  show('#login');
  $('#login-btn').disabled = true;
  $('#login-err').textContent = 'Configuration manquante : colle tes identifiants Firebase dans le fichier firebase-config.js (voir le guide d’installation).';
  throw new Error('firebase-config manquant');
}
const fbApp = initializeApp(firebaseConfig);
const auth = getAuth(fbApp);
export const fs = initializeFirestore(fbApp, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });

let unsubItems = null, unsubCols = null, unsubCats = null;
export const fetching = new Set();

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
  S.me = user; S.cols = []; S.col = null; S.items = [];
  if (!user) { show('#login'); return; }
  const mail = (user.email || '').toLowerCase();
  $('#setup-mail').textContent = mail;
  $('#me').textContent = 'Connecté : ' + mail;
  unsubCols = onSnapshot(query(collection(fs, 'collections'), where('members', 'array-contains', mail)), snap => {
    S.cols = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.nom || '').localeCompare(b.nom || '', 'fr'));
    if (!S.cols.length) { if (!snap.metadata.fromCache) show('#setup'); return; }
    const wanted = store.get('col-' + user.uid, null);
    // collection choisie en dernier (changement ou création), sinon celle affichée, sinon la première
    const next = S.cols.find(c => c.id === wanted) || S.cols.find(c => c.id === S.col?.id) || S.cols[0];
    selectCollection(next);
  }, e => { show('#setup'); $('#setup-err').textContent = 'Accès refusé à la base (' + e.code + '). Vérifie les règles Firestore (voir le guide).'; });
});

export function selectCollection(c) {
  const changed = !S.col || S.col.id !== c.id;
  S.col = c;
  if (changed) { watchIcon(c.id); watchKeys(c.id); }
  store.set('col-' + S.me.uid, c.id);
  show('#app');
  $('#col-name').textContent = c.nom || 'Ma bibliothèque';
  refreshIcon();
  if (!types().includes(S.filterType) && S.filterType !== 'Tous') S.filterType = 'Tous';
  renderTypes(); renderSettings();
  if (changed) {
    unsubItems && unsubItems(); unsubCats && unsubCats();
    S.cats = new Map();
    S.view = store.get('view-' + S.me.uid + '-' + c.id, {});
    applyTheme(S.view.theme || store.get('theme', 'auto'));
    unsubPrefs && unsubPrefs();
    unsubPrefs = onSnapshot(doc(fs, 'collections', c.id, 'prefs', S.me.uid), snap => {
      if (snap.metadata.hasPendingWrites) return;
      S.view = (snap.exists() ? snap.data()?.view : null) || {};
      applyTheme(S.view.theme);
      store.set('view-' + S.me.uid + '-' + c.id, S.view);
      render(); renderView();
    }, () => {});
    // listes de tomes et livres : synchronisation par différence (voir synchro.js)
    unsubCats = syncCollection({ fs, cid: c.id, name: 'catalogue', field: 'modif',
      onData: (list, info) => { S.cats = new Map(list.map(({ id, ...d }) => [id, d])); S.sync.cats = info; render(); } });
    S.items = []; S.lot = store.get('lot-' + c.id, []);
    S.lot.forEach(e => { if (e.status === 'recherche' || e.status === 'reseau') lookupLot(e); });
    renderLot(); render();
    unsubItems = syncCollection({ fs, cid: c.id, name: 'items', field: 'maj',
      onData: (list, info) => { S.items = list; S.sync.items = info; render(); refreshDuplicates(); },
      onMeta: m => { $('#net').hidden = !m.hasPendingWrites && navigator.onLine; },
      onError: e => toast('Lecture de la collection impossible (' + e.code + ').') });
  }
}
window.addEventListener('online', () => { $('#net').hidden = true; });
window.addEventListener('offline', () => { $('#net').hidden = false; });

$('#setup-btn').addEventListener('click', async () => {
  const nom = $('#setup-name').value.trim() || 'Notre collection';
  $('#setup-btn').disabled = true;
  try { await addDoc(collection(fs, 'collections'), { nom, owner: S.me.uid, members: [S.me.email.toLowerCase()], types: DEFAULT_TYPES, cree: Date.now() }); }
  catch (e) { $('#setup-err').textContent = 'Création impossible (' + e.code + '). Vérifie les règles Firestore.'; }
  finally { $('#setup-btn').disabled = false; }
});

export const types = () => (S.col?.types?.length ? S.col.types : DEFAULT_TYPES);
export const versions = () => (S.col?.versions?.length ? S.col.versions : DEFAULT_VERSIONS);
export const VIEW_OPTS = [
  ['Liste des séries', [['L_cover', 'Couvertures'], ['L_type', 'Type (Manga, BD…)'], ['L_who', 'Auteur et éditeur'], ['L_count', 'Nombre de tomes'], ['L_read', 'Progression de lecture'], ['L_value', 'Valeur de la série'], ['L_missing', 'Tomes manquants'], ['L_next', 'Prochaine sortie']]],
  ['Page d’une série', [['S_unowned', 'Tomes que je n’ai pas'], ['S_cover', 'Couvertures'], ['S_price', 'Prix'], ['S_title', 'Titres des tomes'], ['S_autres', 'Autres éditions existantes'], ['S_lu', 'Bouton « Lu »'], ['S_retired', 'Livres retirés (perdus, abîmés…)']]],
  ['En-tête', [['H_value', 'Valeur de la collection']]]
];
export const V = k => S.view[k] !== false;   // tout est affiché par défaut
let unsubPrefs = null;
export const active = () => S.items.filter(i => !i.retire);
export const itemsRef = () => collection(fs, 'collections', S.col.id, 'items');

/* ================= regroupement des livres par série ================= */
// case d'un livre dans sa série : son numéro de tome ; sans numéro (jeux de rôle, hors-séries, livres uniques…),
// une case par titre (ou par code EAN si le titre manque) : sinon un livre de base et un supplément
// devenaient deux « versions » du même tome
export const tomeKey = it => typeof it.tome === 'number' ? it.tome : 'x:' + (norm(it.titre) || (it.ean ? 'ean' + it.ean : ''));
// et l'inverse, pour les boutons de la page d'une série (data-open)
export const parseTomeKey = s => s === '' || s == null ? null : /^\d+(\.\d+)?$/.test(s) ? Number(s) : s;
// recalculé seulement quand les livres ou les listes de tomes changent (nouvel instantané Firestore)
let gCache = null;
export function groups() {
  if (gCache && gCache.items === S.items && gCache.cats === S.cats) return gCache.out;
  const out = buildGroups();
  gCache = { items: S.items, cats: S.cats, out };
  return out;
}
function buildGroups() {
  const m = new Map();
  for (const it of S.items) { const k = norm(it.serie) || '~'; if (!m.has(k)) m.set(k, { key: k, all: [] }); m.get(k).all.push(it); }
  const out = [];
  for (const g of m.values()) {
    g.items = g.all.filter(i => !i.retire);        // livres présents dans la collection
    g.retired = g.all.filter(i => i.retire);       // perdus, abîmés, donnés… (fiche gardée)
    g.serie = mostCommon(g.all.map(i => i.serie)) || 'Sans série';
    g.auteur = mostCommon(g.all.map(i => i.auteur));
    g.editeur = mostCommon(g.all.map(i => i.editeur));
    g.type = mostCommon(g.all.map(i => i.type)) || 'Autre';
    const t = new Map(), rt = new Map();
    for (const it of g.items) { const k = tomeKey(it); if (!t.has(k)) t.set(k, []); t.get(k).push(it); }
    for (const it of g.retired) { const k = tomeKey(it); if (!rt.has(k)) rt.set(k, []); rt.get(k).push(it); }
    g.tomes = t; g.rtomes = rt;
    g.readT = [...t.values()].filter(vs => vs.some(i => i.lu)).length;   // tomes lus (au moins une version)
    g.unread = t.size - g.readT;
    g.recent = Math.max(0, ...g.all.map(i => i.ajout || 0));
    const ints = [...t.keys()].filter(k => Number.isInteger(k) && k > 0);
    const max = ints.length ? Math.max(...ints) : 0;
    g.slug = slug(g.key);
    g.cat = S.cats.get(g.slug) || null;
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
  for (const [id, c] of S.cats) {
    if (!c.suivie || have.has(id)) continue;
    const ts = (c.tomes || []).filter(x => Number.isInteger(x.t));
    const total = Math.max(0, ...ts.map(x => x.t));
    out.push({ key: norm(c.serie), slug: id, serie: c.serie, auteur: c.auteur || '', editeur: c.editeur || '', type: c.type || 'Autre', items: [], all: [], retired: [], tomes: new Map(), rtomes: new Map(), cat: c, total,
      missing: Array.from({ length: total }, (_, i) => i + 1), special: 0, value: 0, next: total + 1, suivie: true, readT: 0, unread: 0, recent: c.maj || 0, upcoming: (c.tomes || []).filter(x => isUpcoming(x.sortie)).sort((a, b) => sortieKey(a.sortie) - sortieKey(b.sortie)),
      prix: num(mostCommon(ts.filter(x => typeof x.prix === 'number').map(x => String(x.prix)))) });
  }
  return out.sort((a, b) => a.serie.localeCompare(b.serie, 'fr', { sensitivity: 'base' }));
}

/* ================= séries connues, recherche d'une série, doublons ================= */
export const knownSeries = () => [...new Set([...groups().map(g => g.serie), ...[...S.cats.values()].map(c => c.serie), ...store.get('known2', [])].filter(Boolean))];
export function rememberSeries(names) { const k = store.get('known2', []); for (const n of names) if (n && !k.some(x => norm(x) === norm(n))) k.unshift(n); store.set('known2', k.slice(0, 400)); }
export function didYouMean(text) {
  let best = null, bs = 0;
  for (const n of knownSeries()) { if (norm(n) === norm(text)) return null; const sc = fuzzyScore(text, n); if (sc > bs) { bs = sc; best = n; } }
  return bs >= 0.7 ? best : null;
}
// série de la collection qui correspond à un livre (même nom ET éditeur compatible).
// homonyme : série du même nom chez un autre éditeur (ex. Léviathan Kmics / Léviathan Ki-oon)
export function findEdition(serie, editeur) {
  const k = norm(serie), kb = norm(baseName(serie)); if (!k) return { g: null, homonyme: null };
  const gs = groups();
  const exact = gs.filter(g => g.key === k || norm(baseName(g.serie)) === kb || similar(baseName(g.serie), baseName(serie)));
  // nom exact d'abord (une série déjà suffixée « (Ki-oon) » est choisie en connaissance de cause)
  const named = exact.find(g => g.key === k && (!editeur || pubCompatible(g.editeur, editeur) || sameEditionOk(g.serie, editeur)));
  if (named) return { g: named, homonyme: null };
  const ok = exact.filter(g => pubCompatible(g.editeur, editeur) || sameEditionOk(g.serie, editeur)).sort((a, b) => b.items.length - a.items.length)[0];
  if (ok) return { g: ok, homonyme: null };
  // homonyme cité dans la question : de préférence la série qui porte exactement ce nom
  return { g: null, homonyme: exact.sort((a, b) => (b.key === k) - (a.key === k) || b.items.length - a.items.length)[0] || null };
}
// choix « c'est la même série » mémorisé (série + éditeur), pour ne pas reposer la question
const sameEditionOk = (serie, editeur) => store.get('meme-' + (S.col?.id || ''), []).includes(norm(baseName(serie)) + '|' + pubKey(editeur));
export function rememberSameEdition(serie, editeur) { const k = 'meme-' + (S.col?.id || ''), l = store.get(k, []), v = norm(baseName(serie)) + '|' + pubKey(editeur); if (!l.includes(v)) store.set(k, [...l, v].slice(-200)); }
export const findGroup = (serie, fuzzy = true) => {
  const k = norm(serie); if (!k) return null;
  const gs = groups();
  return gs.find(g => g.key === k) || (fuzzy ? gs.filter(g => similar(g.serie, serie)).sort((a, b) => b.items.length - a.items.length)[0] : null) || null;
};
let dupCache = null;
const dupBucket = n => { const x = norm(n).replace(/ /g, ''); return x.length < 6 ? 'court:' + x : x.slice(0, 3) + '|' + x.slice(-3); };
export function duplicatePairs() {
  const all = groups(), ignList = store.get('ign-' + (S.col?.id || ''), []), ik = ignList.join('§');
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
