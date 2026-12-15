// Petits outils communs : sélection, échappement, normalisation du texte, prix, dates, stockage local, fautes de frappe

/* ================= outils ================= */
// numéro de version, affiché dans Réglages > Sauvegarde (pour savoir si la mise à jour est bien arrivée)
export const VERSION = '15/12/2026 · 10';
export const $ = s => document.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const normRaw = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// mémorisé : les mêmes noms de série reviennent des milliers de fois par affichage
const normMemo = new Map();
export const norm = s => { const k = String(s ?? ''); let v = normMemo.get(k); if (v === undefined) { if (normMemo.size > 50000) normMemo.clear(); v = normRaw(k); normMemo.set(k, v); } return v; };
const EURO = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }); // créé une seule fois (toLocaleString le recrée à chaque appel)
export const euro = n => (typeof n === 'number' && isFinite(n)) ? EURO.format(n) : '';
export const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : null; };
// formats habituels (pas des éditions spéciales)
const STD_VERSIONS = new Set(['normale', 'broche', 'relie', 'poche']);
export const isSpecial = v => !!v && !STD_VERSIONS.has(norm(v));
export const DEFAULT_VERSIONS = ['Normale', 'Broché', 'Relié', 'Poche', 'Collector', 'Limité', 'Intégrale', 'Coffret'];
export const RETRAITS = ['Perdu', 'Abîmé', 'Donné ou vendu', 'Autre'];
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
export function sortieParts(s) { const m = String(s || '').match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/); return m ? { y: +m[1], m: m[2] ? +m[2] : null, d: m[3] ? +m[3] : null } : null; }
// vrai si la date est dans le futur (un mois sans jour = « ce mois-ci » compte comme à venir)
export function isUpcoming(s) {
  const p = sortieParts(s); if (!p) return false;
  const t = new Date(), ty = t.getFullYear(), tm = t.getMonth() + 1, td = t.getDate();
  if (p.y !== ty) return p.y > ty;
  if (p.m === null) return false;
  if (p.m !== tm) return p.m > tm;
  return p.d === null || p.d > td;
}
export const fmtSortie = s => { const p = sortieParts(s); return !p ? '' : p.d ? `${p.d} ${MOIS[p.m - 1]} ${p.y}` : p.m ? `${MOIS[p.m - 1]} ${p.y}` : String(p.y); };
export const sortieKey = s => { const p = sortieParts(s); return p ? p.y * 10000 + (p.m || 12) * 100 + (p.d || 28) : 1e9; };
export const frDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') ? s.split('-').reverse().join('/') : '';
export const DEFAULT_TYPES = ['Manga', 'BD', 'Comics', 'Jeunesse', 'Roman', 'Jeu de rôle', 'Artbook'];
export const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
let toastT = null;
export function toast(msg) { const t = $('#toast'); $('#toast-t').textContent = msg; t.hidden = !msg; clearTimeout(toastT); if (msg) toastT = setTimeout(() => { t.hidden = true; }, 7000); }
export function show(id) { for (const s of ['#login', '#setup', '#app']) $(s).hidden = s !== id; }

/* ================= séries : noms, numéros de tomes, ressemblance ================= */
export function mostCommon(arr) { const c = new Map(); let best = '', bn = 0; for (const a of arr) { if (!a) continue; const n = (c.get(a) || 0) + 1; c.set(a, n); if (n > bn) { bn = n; best = a; } } return best; }
export function slug(k) { return (String(k).replace(/ /g, '-').slice(0, 140)) || 'x'; }
export function ranges(a) { const r = []; for (const n of a) { const l = r[r.length - 1]; if (l && n === l[1] + 1) l[1] = n; else r.push([n, n]); } return r; }
export const rangeLabel = ([a, b]) => a === b ? 'T' + a : `T${a} à T${b}`;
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
export function similar(a, b) {
  const x = norm(a).replace(/ /g, ''), y = norm(b).replace(/ /g, '');
  if (!x || !y) return false;
  if (x === y) return true;
  if (Math.min(x.length, y.length) < 6) return false;
  if (x.slice(0, 3) !== y.slice(0, 3) || x.slice(-3) !== y.slice(-3)) return false; // évite « Dragon Ball » / « Dragon Ball Z »
  return lev(x, y) <= (Math.max(x.length, y.length) > 15 ? 2 : 1);
}
// ---- recherche tolérante : majuscules, accents, ponctuation, fautes de frappe, mots incomplets ----
export const STOP = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'a', 'au', 'aux', 'et', 'en', 'un', 'une', 'of', 'the', 'and', 'to', 'tome', 't', 'vol', 'volume']);
export function wordScore(qw, words) {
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
export function fuzzyScore(query, text) {
  const qws = norm(query).split(' ').filter(w => w && !STOP.has(w));
  if (!qws.length) return 0;
  const words = norm(text).split(' ').filter(Boolean);
  return qws.reduce((sum, w) => sum + wordScore(w, words), 0) / qws.length;
}

/* ================= éditeurs et éditions ================= */
// « Éditions Glénat », « Glénat » et « Glenat Manga » doivent se reconnaître comme le même éditeur
const PUB_MOTS = new Set(['editions', 'edition', 'ed', 'eds', 'editeur', 'editeurs', 'publishing', 'publications', 'publication', 'sas', 'sarl', 'sa', 'france', 'groupe', 'group', 'presse', 'livres', 'la', 'le', 'les', 'l', 'd', 'de', 'du', 'des']);
export const pubKey = e => norm(e).split(' ').filter(w => w && !PUB_MOTS.has(w)).join('');
// deux éditeurs compatibles : l'un des deux inconnu, ou l'un est le début de l'autre (glenat / glenatmanga)
// (ou l'un contient l'autre, à partir de 4 lettres : « Dargaud-Bénélux-Kana » / « Kana »)
export function pubCompatible(a, b) { const x = pubKey(a), y = pubKey(b); return !x || !y || x.startsWith(y) || y.startsWith(x) || (y.length >= 4 && x.includes(y)) || (x.length >= 4 && y.includes(x)); }
// nom de série sans le suffixe d'édition ajouté pour distinguer deux homonymes : « Léviathan (Ki-oon) » -> « Léviathan »
export const baseName = s => String(s || '').replace(/\s*\([^()]*\)\s*$/, '').trim() || String(s || '').trim();
// livre édité en français : ISBN 978-2… ou 979-10… (France, Belgique, Suisse, Québec)
export const frIsbn = ean => /^97(82|910)/.test(String(ean || ''));
// préfixe exact de l'éditeur dans un ISBN français (plages officielles de l'agence internationale ISBN)
// ex. 978-2-493994… = Kmics, 979-10-327… = Ki-oon
const ISBN_RANGES = {
  '9782': [['00', '19'], ['200', '349'], ['35000', '39999'], ['400', '486'], ['487000', '494999'], ['495', '495'], ['4960', '4966'], ['49670', '49699'], ['497', '527'], ['5280', '5299'], ['530', '699'], ['7000', '8399'], ['84000', '89999'], ['900000', '919799'], ['91980', '91980'], ['919810', '919942'], ['9199430', '9199689'], ['919969', '949999'], ['9500000', '9999999']],
  '97910': [['00', '19'], ['200', '699'], ['7000', '8999'], ['90000', '97599'], ['976000', '999999']],
};
export function isbnRegistrant(ean) {
  ean = String(ean || '');
  for (const [pre, ranges] of Object.entries(ISBN_RANGES)) {
    if (!ean.startsWith(pre)) continue;
    const rest = ean.slice(pre.length);
    for (const [a, b] of ranges) { const r = rest.slice(0, a.length); if (r.length === a.length && r >= a && r <= b) return pre + r; }
  }
  return '';
}
