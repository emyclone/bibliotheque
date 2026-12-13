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
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const euro = n => (typeof n === 'number' && isFinite(n)) ? n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }) : '';
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : null; };
const isSpecial = v => v && norm(v) !== 'normale';
const DEFAULT_TYPES = ['Manga', 'BD', 'Comics', 'Jeunesse', 'Roman', 'Jeu de rôle', 'Artbook'];
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
let toastT = null;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = !msg; clearTimeout(toastT); if (msg) toastT = setTimeout(() => { t.hidden = true; }, 6000); }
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
let unsubItems = null, unsubCols = null;
let filterType = 'Tous', search = '';
const open = new Set();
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
  store.set('col-' + me.uid, c.id);
  show('#app');
  $('#col-name').textContent = c.nom || 'Ma bibliothèque';
  if (!types().includes(filterType) && filterType !== 'Tous') filterType = 'Tous';
  renderTypes(); renderSettings();
  if (changed) {
    unsubItems && unsubItems();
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
const itemsRef = () => collection(fs, 'collections', col.id, 'items');

/* ================= regroupement ================= */
function mostCommon(arr) { const c = new Map(); let best = '', bn = 0; for (const a of arr) { if (!a) continue; const n = (c.get(a) || 0) + 1; c.set(a, n); if (n > bn) { bn = n; best = a; } } return best; }
function groups() {
  const m = new Map();
  for (const it of items) { const k = norm(it.serie) || '~'; if (!m.has(k)) m.set(k, { key: k, items: [] }); m.get(k).items.push(it); }
  const out = [];
  for (const g of m.values()) {
    g.serie = mostCommon(g.items.map(i => i.serie)) || 'Sans série';
    g.auteur = mostCommon(g.items.map(i => i.auteur));
    g.editeur = mostCommon(g.items.map(i => i.editeur));
    g.type = mostCommon(g.items.map(i => i.type)) || 'Autre';
    const t = new Map();
    for (const it of g.items) { const k = typeof it.tome === 'number' ? it.tome : null; if (!t.has(k)) t.set(k, []); t.get(k).push(it); }
    g.tomes = t;
    const ints = [...t.keys()].filter(k => Number.isInteger(k) && k > 0);
    const max = ints.length ? Math.max(...ints) : 0;
    g.missing = []; for (let i = 1; i <= max; i++) if (!t.has(i)) g.missing.push(i);
    g.special = g.items.filter(i => isSpecial(i.version)).length;
    g.value = g.items.reduce((s, i) => s + (typeof i.prix === 'number' ? i.prix : 0), 0);
    g.next = max + 1;
    g.prix = num(mostCommon(g.items.filter(i => typeof i.prix === 'number' && !isSpecial(i.version)).map(i => String(i.prix))));
    out.push(g);
  }
  return out.sort((a, b) => a.serie.localeCompare(b.serie, 'fr', { sensitivity: 'base' }));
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
const findGroup = (serie, fuzzy = true) => {
  const k = norm(serie); if (!k) return null;
  const gs = groups();
  return gs.find(g => g.key === k) || (fuzzy ? gs.filter(g => similar(g.serie, serie)).sort((a, b) => b.items.length - a.items.length)[0] : null) || null;
};
function duplicatePairs() {
  const gs = groups(), ign = new Set(store.get('ign-' + (col?.id || ''), [])), out = [];
  for (let i = 0; i < gs.length; i++) for (let j = i + 1; j < gs.length; j++) {
    const a = gs[i], b = gs[j], key = [a.key, b.key].sort().join('|');
    if (!ign.has(key) && similar(a.serie, b.serie)) { const [big, small] = a.items.length >= b.items.length ? [a, b] : [b, a]; out.push({ big, small, key }); }
  }
  return out;
}

/* ================= affichage collection ================= */
function renderTypes() {
  const present = new Set(items.map(i => i.type));
  const list = ['Tous', ...types(), ...[...present].filter(t => t && !types().includes(t))];
  $('#types').innerHTML = list.map(t => `<button type="button" class="chip" data-type="${esc(t)}" aria-pressed="${t === filterType}">${esc(t)}</button>`).join('');
  $('#f-type').innerHTML = [...new Set([...types(), ...present])].filter(Boolean).map(t => `<option>${esc(t)}</option>`).join('');
}
function verBtn(it) {
  const v = it.version || 'Normale';
  return `<button type="button" class="v${isSpecial(v) ? ' special' : ''}" data-id="${esc(it.id)}"><strong>${esc(v)}</strong><small>${esc([euro(it.prix), it.titre].filter(Boolean).join(' · ') || 'Modifier')}</small></button>`;
}
function render() {
  const gs = groups();
  $('#s-series').textContent = gs.length;
  $('#s-vols').textContent = items.length;
  $('#s-val').textContent = euro(items.reduce((s, i) => s + (typeof i.prix === 'number' ? i.prix : 0), 0)) || '0 €';
  $('#dl-series').innerHTML = gs.map(g => `<option value="${esc(g.serie)}"></option>`).join('');
  $('#dl-editeur').innerHTML = [...new Set(items.map(i => i.editeur).filter(Boolean))].sort().map(e => `<option value="${esc(e)}"></option>`).join('');
  renderTypes();

  const q = norm(search);
  const shown = gs.filter(g => (filterType === 'Tous' || g.type === filterType) &&
    (!q || g.items.some(i => norm([i.serie, i.auteur, i.editeur, i.titre, i.version].join(' ')).includes(q))));
  if (!items.length) { $('#list').innerHTML = `<div class="empty"><h2>Ta collection est vide</h2><p>Scanne tes livres à la suite (scannette ou bouton « Scanner »), puis clique sur « Tout ajouter ».</p></div>`; return; }
  const dups = duplicatePairs();
  $('#dups').hidden = !dups.length;
  $('#dups-list').innerHTML = dups.map(d => `<div class="lrow" style="grid-template-columns:minmax(0,1fr) auto"><div><div class="t">« ${esc(d.small.serie)} » ressemble à « ${esc(d.big.serie)} »</div><div class="s">${d.small.items.length} livre${d.small.items.length > 1 ? 's' : ''} à déplacer dans « ${esc(d.big.serie)} » (${d.big.items.length} livre${d.big.items.length > 1 ? 's' : ''})</div></div>
    <div class="lbtn"><button class="btn main" type="button" data-merge="${esc(d.small.key)}" data-into="${esc(d.big.key)}">Fusionner</button><button class="btn ghost" type="button" data-ign="${esc(d.key)}">Ce sont 2 séries</button></div></div>`).join('');
  if (!shown.length) { $('#list').innerHTML = `<div class="empty"><p>Aucune série ne correspond. Appuie sur Entrée pour chercher « ${esc(search)} » dans les bases de livres.</p></div>`; return; }

  $('#list').innerHTML = shown.map(g => {
    const isOpen = open.has(g.key) || (q && shown.length <= 2);
    const nb = g.tomes.size;
    const meta = [`${nb} tome${nb > 1 ? 's' : ''}`, g.items.length > nb ? `${g.items.length} exemplaires` : '', g.special ? `${g.special} version${g.special > 1 ? 's' : ''} spéciale${g.special > 1 ? 's' : ''}` : '', g.value ? euro(g.value) : ''].filter(Boolean).join(' · ');
    let body = '';
    if (isOpen) {
      const gaps = ranges(g.missing).map(r => ({ gap: r, k: r[0] }));
      const keys = [...[...g.tomes.keys()].map(k => ({ k })), ...gaps].sort((a, b) => (a.k ?? -1) - (b.k ?? -1));
      const rows = keys.map(({ k, gap }) => {
        if (gap) return `<div class="tome gap"><b>${gap[0] === gap[1] ? 'T' + gap[0] : 'T' + gap[0] + '–' + gap[1]}</b><div class="vers">${gap[0] === gap[1] ? 'Manquant' : (gap[1] - gap[0] + 1) + ' tomes manquants'} <button type="button" class="v plus" data-add="${esc(g.key)}" data-tome="${gap[0]}">+ Ajouter le T${gap[0]}</button></div></div>`;
        const vs = g.tomes.get(k).slice().sort((a, b) => (isSpecial(a.version) ? 1 : 0) - (isSpecial(b.version) ? 1 : 0));
        return `<div class="tome"><b>${k === null ? '—' : 'T' + esc(k)}</b><div class="vers">${vs.map(verBtn).join('')}<button type="button" class="v plus" data-add="${esc(g.key)}" data-tome="${k ?? ''}" aria-label="Ajouter une autre version de ce tome">+ Version</button></div></div>`;
      }).join('');
      body = `<div class="tomes">${rows}<div class="tools"><button type="button" class="btn" data-add="${esc(g.key)}" data-tome="${g.next}">+ Tome ${g.next}</button><button type="button" class="btn ghost" data-serie="${esc(g.key)}">Modifier la série</button></div></div>`;
    }
    return `<article class="serie${isOpen ? ' open' : ''}"><button type="button" class="head" data-k="${esc(g.key)}" aria-expanded="${isOpen}">
      <span class="type ${esc(g.type)}">${esc(g.type)}</span><h3>${esc(g.serie)}</h3>
      <p class="who">${esc([g.auteur, g.editeur].filter(Boolean).join(' · ') || 'Auteur et éditeur à compléter')}</p>
      <p class="meta">${esc(meta)}</p>
      ${g.missing.length ? `<p class="miss">Manque : ${(r => r.slice(0, 6).map(rangeLabel).join(', ') + (r.length > 6 ? '…' : ''))(ranges(g.missing))}</p>` : ''}
    </button>${body}</article>`;
  }).join('');
}

/* ================= recherche dans les bases de livres ================= */
const MANGA_PUB = /ki-?oon|kana|pika|kurokawa|tonkam|kaz[eé]|crunchyroll|akata|doki|mangetsu|meian|nobi|komikku|vega|delcourt.?tonkam|panini manga|soleil manga|glénat manga|glenat manga|ototo|black box|naban|h2t|taifu|kotoji|noeve|michel lafon manga|casterman.?sakka|sakka|isan manga|ankama manga|hachette manga|mana books/i;
function guessVersion(t) {
  const s = norm(t);
  if (/collector/.test(s)) return 'Collector';
  if (/edition limitee|tirage limite/.test(s)) return 'Édition limitée';
  if (/integrale/.test(s)) return 'Intégrale';
  if (/coffret/.test(s)) return 'Coffret';
  if (/perfect/.test(s)) return 'Perfect Edition';
  if (/deluxe/.test(s)) return 'Deluxe';
  return '';
}
function parseTitle(t) {
  t = String(t || '').trim();
  let m = t.match(/^(.*?)[\s,.:;–—-]*\b(?:t(?:ome)?|vol(?:ume)?|n°|no|#)\.?\s*0*(\d+(?:[.,]\d)?)\b\s*[:.\-–—]?\s*(.*)$/i);
  if (m && m[1].trim()) return { serie: m[1].trim(), tome: num(m[2]), titre: m[3].trim() };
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
  else if (part) { out.serie = titre200; out.tome = num((part.match(/\d+(?:[.,]\d)?/) || [])[0]); out.titre = partTitle; }
  else if (f225 && sf(f225, 'v') && /\d/.test(sf(f225, 'v')) && !titre200) { out.serie = sf(f225, 'a'); out.tome = num((sf(f225, 'v').match(/\d+/) || [])[0]); }
  else Object.assign(out, parseTitle(titre200));
  out.version = guessVersion([titre200, sf(f200, 'e'), sf(df('010')[0], 'b')].join(' '));
  const authors = ['700', '701', '702'].flatMap(df).slice(0, 3).map(d => [sf(d, 'b'), sf(d, 'a')].filter(Boolean).join(' ')).filter(Boolean);
  out.auteur = authors.join(', ');
  out.editeur = sf(df('214')[0], 'c') || sf(df('210')[0], 'c');
  const price = sf(df('010')[0], 'd');
  const pm = price.match(/(\d+(?:[.,]\d{1,2})?)\s*(?:EUR|€)/i);
  out.prix = pm ? num(pm[1]) : null;
  out.ean = (sf(df('073')[0], 'a') || sf(df('010')[0], 'a')).replace(/\D/g, '');
  out.serie = cleanVersion((out.serie || '').replace(/\s*\[[^\]]*\]\s*/g, ' ').trim());
  return out;
}
async function bnf(cql, max = 5) {
  const url = 'https://catalogue.bnf.fr/api/SRU?version=1.2&operation=searchRetrieve&recordSchema=unimarcXchange&maximumRecords=' + max + '&query=' + encodeURIComponent(cql);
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
  return { src: 'Google Books', serie: cleanVersion(p.serie), tome: p.tome, titre: p.titre, auteur: (i.authors || []).join(', '), editeur: i.publisher || '', prix: price ?? null, ean, version: guessVersion(full), _cat: (i.categories || []).join(' ') };
}
async function google(q, max = 10) {
  const d = await getJSON('https://www.googleapis.com/books/v1/volumes?country=FR&printType=books&maxResults=' + max + '&q=' + encodeURIComponent(q));
  return (d.items || []).map(parseGoogle);
}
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
  delete o._cat;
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
function inCollection(ean) { return items.filter(i => String(i.ean || '') === ean); }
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
  saveLot(); renderLot();
}
function refreshDuplicates() {
  let ch = false;
  for (const e of lot) if (e.status !== 'doublon' && inCollection(e.ean).length && !e.saved) { e.status = 'doublon'; e.sel = false; ch = true; }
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
  const ready = lot.filter(e => e.sel && e.data?.serie && e.status !== 'recherche').length;
  $('#lot-h').textContent = `Livres scannés (${lot.length})`;
  $('#lot-save').textContent = ready ? `Tout ajouter (${ready})` : 'Tout ajouter';
  $('#lot-save').disabled = !ready;
  const TAG = { recherche: ['wait', 'Recherche'], ok: ['ok', 'Trouvé'], inconnu: ['no', 'À compléter'], doublon: ['dup', 'Déjà possédé'] };
  $('#lot-list').innerHTML = lot.map(e => {
    const d = e.data || {}, [cls, txt] = TAG[e.status] || TAG.inconnu;
    const sub = [d.version && d.version !== 'Normale' ? d.version : '', euro(d.prix), d.editeur, e.ean].filter(Boolean).join(' · ');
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
  if (dl) { lot = lot.filter(l => l.lid !== dl.dataset.ldel); saveLot(); renderLot(); }
});
let clearArm = null;
$('#lot-clear').addEventListener('click', () => {
  const b = $('#lot-clear');
  if (!b.classList.contains('armed')) { b.classList.add('armed', 'danger'); b.textContent = 'Confirmer'; clearTimeout(clearArm); clearArm = setTimeout(() => { b.classList.remove('armed', 'danger'); b.textContent = 'Vider'; }, 4000); return; }
  b.classList.remove('armed', 'danger'); b.textContent = 'Vider';
  lot = []; saveLot(); renderLot();
});
function cleanItem(d) {
  return {
    serie: String(d.serie || '').trim(), tome: typeof d.tome === 'number' ? d.tome : num(d.tome), version: String(d.version || '').trim() || 'Normale',
    titre: String(d.titre || '').trim(), auteur: String(d.auteur || '').trim(), editeur: String(d.editeur || '').trim(), type: String(d.type || types()[0]).trim(),
    prix: typeof d.prix === 'number' ? d.prix : num(d.prix), ean: String(d.ean || '').replace(/\D/g, ''), notes: String(d.notes || '').trim()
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
    ready.forEach(e => open.add(norm(e.data.serie)));
    const ids = new Set(ready.map(e => e.lid));
    lot = lot.filter(e => !ids.has(e.lid)); saveLot(); renderLot();
    toast(`${ready.length} livre${ready.length > 1 ? 's' : ''} ajouté${ready.length > 1 ? 's' : ''} à la collection.`);
  } finally { b.disabled = false; renderLot(); }
});

/* ================= fiche livre ================= */
const F = ['serie', 'tome', 'version', 'titre', 'auteur', 'editeur', 'type', 'prix', 'ean', 'notes'];
function openForm(o = {}, ctx = { mode: 'new' }, note = '') {
  form = { mode: ctx.mode, id: ctx.id || null, lid: ctx.lid || null };
  renderTypes();
  for (const k of F) $('#f-' + k).value = (k === 'prix' && typeof o.prix === 'number') ? String(o.prix).replace('.', ',') : (o[k] ?? '');
  if (!o.type) $('#f-type').value = store.get('last-type', types()[0]);
  if (o.type && ![...$('#f-type').options].some(op => op.value === o.type)) { $('#f-type').insertAdjacentHTML('beforeend', `<option>${esc(o.type)}</option>`); $('#f-type').value = o.type; }
  $('#f-h').textContent = { new: 'Nouveau livre', edit: 'Modifier ce livre', lot: 'Livre scanné' }[form.mode];
  $('#f-save').textContent = form.mode === 'lot' ? 'Ajouter à la collection' : 'Enregistrer';
  $('#f-note').textContent = note;
  const del = $('#f-del'); del.hidden = form.mode === 'new'; del.textContent = form.mode === 'lot' ? 'Retirer de la liste' : 'Supprimer'; del.classList.remove('armed');
  $('#dlg').showModal();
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
$('#f-cancel').addEventListener('click', () => $('#dlg').close());
$('#form').addEventListener('submit', async e => {
  e.preventDefault();
  const raw = {}; for (const k of F) raw[k] = $('#f-' + k).value;
  const o = cleanItem(raw);
  if (!o.serie) { $('#f-serie').focus(); return; }
  store.set('last-type', o.type);
  try {
    if (form.mode === 'edit') {
      const old = items.find(i => i.id === form.id) || {};
      setDoc(doc(itemsRef(), form.id), { ...o, ajout: old.ajout || Date.now(), par: old.par || me.email, maj: Date.now() }).catch(err => toast('Erreur d’enregistrement (' + err.code + ').'));
    } else {
      setDoc(doc(itemsRef()), { ...o, ajout: Date.now(), maj: Date.now(), par: me.email }).catch(err => toast('Erreur d’enregistrement (' + err.code + ').'));
      if (form.mode === 'lot') { lot = lot.filter(l => l.lid !== form.lid); saveLot(); renderLot(); }
    }
    open.add(norm(o.serie));
    $('#dlg').close();
    toast(`Enregistré : ${o.serie}${o.tome !== null ? ' — T' + o.tome : ''} · ${o.version}`);
    $('#q').value = ''; search = ''; render();
  } catch (err) { $('#f-note').textContent = 'Échec de l’enregistrement : ' + (err.code || err.message); }
});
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
async function titleSearch(text) {
  $('#results').hidden = false;
  $('#res-h').textContent = `Recherche « ${text} »…`;
  $('#res-list').innerHTML = '';
  const [b, g] = await Promise.allSettled([bnf('bib.title all "' + text.replace(/"/g, '') + '"', 8), google('intitle:' + text + ' ' , 12)]);
  const all = [...(b.status === 'fulfilled' ? b.value : []), ...(g.status === 'fulfilled' ? g.value : [])];
  const seen = new Set();
  resCache = all.filter(r => r.serie && !(r.ean && seen.has(r.ean)) && (r.ean ? seen.add(r.ean) : true)).map(harmonize);
  $('#res-h').textContent = resCache.length ? `Résultats pour « ${text} »` : `Rien trouvé pour « ${text} »`;
  $('#res-list').innerHTML = resCache.map((r, i) => `<button type="button" class="res" data-res="${i}"><b>${esc(r.serie)}${typeof r.tome === 'number' ? ' — T' + esc(r.tome) : ''}</b>${r.version && r.version !== 'Normale' ? ' · ' + esc(r.version) : ''}<br><span class="muted" style="font-size:14px">${esc([r.titre, r.auteur, r.editeur, euro(r.prix), r.ean, r.src].filter(Boolean).join(' · '))}</span></button>`).join('')
    || `<p style="padding:12px 16px;margin:0" class="muted">Essaie avec moins de mots, ou crée la fiche à la main.</p>`;
}
$('#res-list').addEventListener('click', e => {
  const b = e.target.closest('[data-res]'); if (!b) return;
  const r = resCache[+b.dataset.res];
  const dup = r.ean && inCollection(r.ean).length;
  openForm({ version: 'Normale', ...r, version: r.version || 'Normale' }, { mode: 'new' }, (dup ? 'Attention : ce code EAN est déjà dans ta collection. ' : '') + 'Infos trouvées via ' + r.src + ' : vérifie-les avant d’enregistrer.');
});
$('#res-close').addEventListener('click', () => { $('#results').hidden = true; });
$('#res-manual').addEventListener('click', () => { const v = $('#q').value.trim(); const g = findGroup(v); openForm(g ? { serie: g.serie, auteur: g.auteur, editeur: g.editeur, type: g.type, tome: g.next } : { serie: v }); });

$('#bar').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('#q').value.trim(); if (!v) return;
  const d = v.replace(/[\s-]/g, '');
  if (/^\d{8,13}$/.test(d)) { $('#q').value = ''; search = ''; render(); const r = addToLot(d); if (r && r.status === 'doublon') toast('Déjà dans ta collection : ' + lotLabel(r) + ' (' + (r.data.version || 'Normale') + ')'); return; }
  titleSearch(v);
});
$('#q').addEventListener('input', () => { const v = $('#q').value; search = /^\d[\d\s-]*$/.test(v.trim()) ? '' : v; render(); });
$('#new-btn').addEventListener('click', () => openForm({}));
$('#types').addEventListener('click', e => { const b = e.target.closest('[data-type]'); if (!b) return; filterType = b.dataset.type; render(); });
async function renameSeries(fromKey, fields) {
  const g = groups().find(x => x.key === fromKey); if (!g) return 0;
  for (let i = 0; i < g.items.length; i += 400) {
    const b = writeBatch(fs);
    for (const it of g.items.slice(i, i + 400)) b.update(doc(itemsRef(), it.id), { ...fields, maj: Date.now() });
    b.commit().catch(err => toast('Erreur de modification (' + err.code + ').'));
  }
  return g.items.length;
}
$('#dups-list').addEventListener('click', async e => {
  const m = e.target.closest('[data-merge]');
  if (m) {
    const into = groups().find(x => x.key === m.dataset.into); if (!into) return;
    const n = await renameSeries(m.dataset.merge, { serie: into.serie, ...(into.auteur ? { auteur: into.auteur } : {}), ...(into.editeur ? { editeur: into.editeur } : {}), type: into.type });
    open.add(into.key); toast(`${n} livre${n > 1 ? 's' : ''} déplacé${n > 1 ? 's' : ''} dans « ${into.serie} ».`);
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
  $('#sr-note').textContent = `Les changements s’appliquent aux ${g.items.length} livre${g.items.length > 1 ? 's' : ''} de la série. Si tu mets le nom d’une autre série, les deux seront fusionnées.`;
  const d = $('#sr-del'); d.classList.remove('armed'); d.textContent = 'Supprimer toute la série';
  $('#serie-dlg').showModal();
}
$('#sr-cancel').addEventListener('click', () => $('#serie-dlg').close());
$('#sr-form').addEventListener('submit', async e => {
  e.preventDefault();
  const serie = $('#sr-serie').value.trim(); if (!serie) return;
  const target = findGroup(serie, false);
  const n = await renameSeries(serieKey, { serie: target && target.key !== serieKey ? target.serie : serie, auteur: $('#sr-auteur').value.trim(), editeur: $('#sr-editeur').value.trim(), type: $('#sr-type').value });
  open.add(norm(serie)); $('#serie-dlg').close();
  toast(target && target.key !== serieKey ? `Séries fusionnées dans « ${target.serie} » (${n} livre${n > 1 ? 's' : ''} déplacé${n > 1 ? 's' : ''}).` : `Série modifiée (${n} livre${n > 1 ? 's' : ''}).`);
});
let srArm = null;
$('#sr-del').addEventListener('click', () => {
  const b = $('#sr-del'), g = groups().find(x => x.key === serieKey); if (!g) return;
  if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = `Confirmer : supprimer ${g.items.length} livre${g.items.length > 1 ? 's' : ''}`; clearTimeout(srArm); srArm = setTimeout(() => { b.classList.remove('armed'); b.textContent = 'Supprimer toute la série'; }, 5000); return; }
  for (let i = 0; i < g.items.length; i += 400) { const bt = writeBatch(fs); for (const it of g.items.slice(i, i + 400)) bt.delete(doc(itemsRef(), it.id)); bt.commit().catch(err => toast('Suppression impossible (' + err.code + ').')); }
  $('#serie-dlg').close(); toast(`Série « ${g.serie} » supprimée.`);
});
$('#list').addEventListener('click', e => {
  const sr = e.target.closest('[data-serie]');
  if (sr) { openSerie(sr.dataset.serie); return; }
  const v = e.target.closest('[data-id]');
  if (v) { const it = items.find(i => i.id === v.dataset.id); if (it) openForm(it, { mode: 'edit', id: it.id }); return; }
  const a = e.target.closest('[data-add]');
  if (a) { const g = groups().find(x => x.key === a.dataset.add); const t = a.dataset.tome; openForm({ serie: g?.serie, auteur: g?.auteur, editeur: g?.editeur, type: g?.type, tome: t === '' ? null : Number(t), version: 'Normale', prix: g?.prix ?? '' }, { mode: 'new' }, g?.prix ? 'Prix repris des autres tomes de la série : vérifie-le.' : ''); return; }
  const h = e.target.closest('[data-k]');
  if (h) { const k = h.dataset.k; open.has(k) ? open.delete(k) : open.add(k); render(); }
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
  $('#st-name').value = col.nom || '';
  $('#st-members').innerHTML = (col.members || []).map(m => `<span class="pill">${esc(m)}${m !== me.email.toLowerCase() ? `<button type="button" data-unmail="${esc(m)}" aria-label="Retirer ${esc(m)}">×</button>` : ' (toi)'}</span>`).join('');
  $('#st-types').innerHTML = types().map(t => `<span class="pill">${esc(t)}<button type="button" data-untype="${esc(t)}" aria-label="Retirer le type ${esc(t)}">×</button></span>`).join('');
  $('#st-switch').innerHTML = cols.map(c => `<option value="${esc(c.id)}" ${c.id === col.id ? 'selected' : ''}>${esc(c.nom || 'Sans nom')}</option>`).join('');
}
const colRef = () => doc(fs, 'collections', col.id);
const stNote = t => { $('#st-note').textContent = t; };
$('#set-btn').addEventListener('click', () => { stNote(''); renderSettings(); $('#settings').showModal(); });
$('#st-close').addEventListener('click', () => $('#settings').close());
$('#st-name-save').addEventListener('click', () => { const n = $('#st-name').value.trim(); if (n) updateDoc(colRef(), { nom: n }).then(() => stNote('Collection renommée.')).catch(e => stNote('Erreur : ' + e.code)); });
$('#st-mail-add').addEventListener('click', () => {
  const m = $('#st-mail').value.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m)) { stNote('Adresse e-mail invalide.'); return; }
  updateDoc(colRef(), { members: arrayUnion(m) }).then(() => { $('#st-mail').value = ''; stNote(m + ' a maintenant accès à cette collection. Elle doit se connecter avec ce compte Google.'); }).catch(e => stNote('Erreur : ' + e.code));
});
$('#st-members').addEventListener('click', e => { const b = e.target.closest('[data-unmail]'); if (b) updateDoc(colRef(), { members: arrayRemove(b.dataset.unmail) }).then(() => stNote(b.dataset.unmail + ' n’a plus accès.')).catch(er => stNote('Erreur : ' + er.code)); });
$('#st-type-add').addEventListener('click', () => { const t = $('#st-type').value.trim(); if (!t) return; if (types().includes(t)) { stNote('Ce type existe déjà.'); return; } updateDoc(colRef(), { types: [...types(), t] }).then(() => { $('#st-type').value = ''; }).catch(e => stNote('Erreur : ' + e.code)); });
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
const COLS = ['serie', 'tome', 'version', 'titre', 'auteur', 'editeur', 'type', 'prix', 'ean', 'notes'];
$('#st-export').addEventListener('click', () => {
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const csv = '﻿' + [COLS.join(';'), ...items.map(i => COLS.map(c => q(c === 'prix' && typeof i.prix === 'number' ? String(i.prix).replace('.', ',') : (c === 'ean' && i.ean ? '\t' + i.ean : i[c]))).join(';'))].join('\r\n');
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
  const idx = k => head.indexOf(k);
  if (idx('serie') < 0) { stNote('Colonne « serie » introuvable dans l’en-tête.'); return; }
  const list = rows.slice(1).map(r => { const o = {}; for (const k of COLS) if (idx(k) >= 0) o[k] = (r[idx(k)] || '').trim(); return cleanItem(o); }).filter(o => o.serie);
  try {
    for (let i = 0; i < list.length; i += 400) { const b = writeBatch(fs); for (const o of list.slice(i, i + 400)) b.set(doc(itemsRef()), { ...o, ajout: Date.now(), maj: Date.now(), par: me.email }); await b.commit(); }
    stNote(`${list.length} livres importés.`); $('#imp-txt').value = ''; $('#imp').hidden = true;
  } catch (e) { stNote('Import interrompu : ' + e.code); }
});

/* ================= appli installable ================= */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
