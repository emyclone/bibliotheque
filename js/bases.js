// Recherche dans les bases de livres : BnF, Google Books, Open Library
import { S } from './etat.js';
import { mostCommon, norm, num, pubCompatible, pubKey } from './outils.js';
import { findEdition, types } from './donnees.js';

/* ================= recherche dans les bases de livres ================= */
export const MANGA_PUB = /asuka|kmics|kbooks|delitoon|webtoon factory|ki-?oon|kana|pika|kurokawa|tonkam|kaz[eé]|crunchyroll|akata|doki|mangetsu|meian|nobi|komikku|vega|delcourt.?tonkam|panini manga|soleil manga|glénat manga|glenat manga|ototo|black box|naban|h2t|taifu|kotoji|noeve|michel lafon manga|casterman.?sakka|sakka|isan manga|ankama manga|hachette manga|mana books/i;
// éditeurs typiques, pour deviner le type d'une édition trouvée (pastilles de la recherche)
export const BD_PUB = /dargaud|dupuis|casterman|lombard|soleil|bamboo|delcourt|gl[eé]nat|futuropolis|rue de s[eè]vres|humano[iï]des|vents d.ouest|grand angle|kennes|steinkis|sarbacane|fluide glacial|marsu|drakoo|le lombard|dupuis/i;
export const COMICS_PUB = /urban comics|panini comics|marvel|dc comics|image comics|delcourt comics|hicomics|komics initiative|404 comics|bliss comics|vestron/i;
export const JEU_PUB = /black book|arkhane|7e cercle|septi[eè]me cercle|john doe|xii singes|agate|chaosium|wizards of the coast|asmodee|lizard|edge entertainment|jeux? de r[oô]le/i;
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
  // sujets et genres (« Bandes dessinées », « Mangas », « Jeux de rôle »…) : servent à deviner le type
  out._cat = ['606', '608'].flatMap(df).map(d => [sf(d, 'a'), sf(d, 'x')].join(' ')).join(' ; ');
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
export async function bnf(cql, max = 5, start = 1) {
  const url = 'https://catalogue.bnf.fr/api/SRU?version=1.2&operation=searchRetrieve&recordSchema=unimarcXchange&maximumRecords=' + max + '&startRecord=' + start + '&query=' + encodeURIComponent(cql);
  // la BnF est parfois lente : 15 s d'attente, et un second essai si la première tentative échoue
  let txt;
  try { txt = await getText(url, 15000); } catch { await new Promise(r => setTimeout(r, 800)); txt = await getText(url, 15000); }
  const xml = new DOMParser().parseFromString(txt, 'application/xml');
  return [...xml.getElementsByTagNameNS('*', 'record')].filter(r => r.getElementsByTagNameNS('*', 'datafield').length && !r.getElementsByTagNameNS('*', 'record').length).map(parseBnfRecord);
}
// Google Books
function isbn10to13(i10) {
  const d = String(i10 || '').replace(/[^0-9Xx]/g, ''); if (d.length !== 10) return '';
  const b = '978' + d.slice(0, 9); let sum = 0;
  for (let k = 0; k < 12; k++) sum += +b[k] * (k % 2 ? 3 : 1);
  return b + ((10 - sum % 10) % 10);
}
function parseGoogle(v) {
  const i = v.volumeInfo || {}, s = v.saleInfo || {};
  const full = [i.title, i.subtitle].filter(Boolean).join(' - ');
  const p = parseTitle(i.title || '');
  if (p.tome === null && i.subtitle) { const p2 = parseTitle((i.title || '') + ' ' + i.subtitle); if (p2.tome !== null) Object.assign(p, p2); }
  // ISBN-13, sinon ISBN-10 converti (certaines fiches Google n'ont que l'ancien format)
  const ids = i.industryIdentifiers || [];
  const ean = ids.find(x => x.type === 'ISBN_13')?.identifier || isbn10to13(ids.find(x => x.type === 'ISBN_10')?.identifier);
  const price = s.listPrice?.currencyCode === 'EUR' ? s.listPrice.amount : (s.retailPrice?.currencyCode === 'EUR' ? s.retailPrice.amount : null);
  const img = i.imageLinks?.thumbnail || i.imageLinks?.smallThumbnail || '';
  const couv = img ? img.replace(/^http:/, 'https:').replace(/&edge=curl/, '') : '';
  return { sortie: i.publishedDate || '', _cat: (i.categories || []).join(' ; '), _full: [full, (i.categories || []).join(' ')].join(' '), src: 'Google Books', serie: cleanVersion(p.serie), tome: p.tome, titre: p.titre, auteur: (i.authors || []).join(', '), editeur: i.publisher || '', prix: price ?? null, ean, version: guessVersion(full), couv, _cat: (i.categories || []).join(' ') };
}
export async function google(q, max = 10, start = 0) {
  const key = S.gkey ? '&key=' + encodeURIComponent(S.gkey) : '';   // clé facultative : limite de recherches bien plus haute
  const d = await getJSON('https://www.googleapis.com/books/v1/volumes?country=FR&printType=books&langRestrict=fr&maxResults=' + max + '&startIndex=' + start + '&q=' + encodeURIComponent(q) + key);
  return (d.items || []).map(parseGoogle);
}
export async function googlePaged(q, pages = 3) { const out = []; for (let p = 0; p < pages; p++) { const r = await google(q, 40, p * 40); out.push(...r); if (r.length < 40) break; } return out; }
export async function bnfPaged(cql, pages = 2) { const out = []; for (let p = 0; p < pages; p++) { const r = await bnf(cql, 50, 1 + p * 50); out.push(...r); if (r.length < 50) break; } return out; }
// Open Library
async function openlib(ean) {
  const d = await getJSON('https://openlibrary.org/api/books?format=json&jscmd=data&bibkeys=ISBN:' + ean);
  const b = d['ISBN:' + ean]; if (!b) return null;
  const p = parseTitle(b.title);
  return { src: 'Open Library', serie: cleanVersion(p.serie), tome: p.tome, titre: b.subtitle || p.titre, auteur: (b.authors || []).map(a => a.name).join(', '), editeur: (b.publishers || []).map(x => x.name).join(', '), prix: null, ean, version: guessVersion(b.title) };
}
// type d'un livre trouvé par code EAN ou par la recherche, dans TA liste de types (Réglages → Listes).
// Avant : à défaut de mieux, le dernier type choisi à la main était repris (un jeu de rôle devenait « Manga »…).
const typeLike = re => types().find(t => re.test(t)) || null;
const T = { jeu: /^jeux?\b|jdr|rpg|r[oô]le/i, manga: /manga|manhwa/i, comics: /comic/i, bd: /^bd\b|bande/i, art: /^art|artbook/i, jeunesse: /jeunesse|enfant/i, roman: /roman/i };
export function guessType(r) {
  const res = guessTypeWhy(r); r._typeGuess = res.guess; return res.type;
}
function guessTypeWhy(r) {
  // 1. la série est déjà dans ta collection
  const g = findEdition(r.serie, r.editeur).g; if (g?.type) return { type: g.type };
  // 2. le type que tu utilises le plus pour cet éditeur
  if (pubKey(r.editeur)) { const own = S.items.filter(i => i.type && pubKey(i.editeur) && pubCompatible(i.editeur, r.editeur)); if (own.length >= 2) return { type: mostCommon(own.map(i => i.type)) }; }
  const cat = (r._cat || '') + ' ' + (r._full || ''), ed = r.editeur || '';
  const first = (...pairs) => { for (const [ok, re] of pairs) if (ok) { const t = typeLike(re); if (t) return { type: t }; } return null; };
  return (
    // 3. sujets BnF / catégories Google les plus parlants
    first([/jeux? de r[oô]le|role[- ]?playing|\bjdr\b|\brpg\b/i.test(cat), T.jeu], [/\bmangas?\b|manhwa|manhua|webtoon/i.test(cat), T.manga], [/art ?books?|\bl'art de\b|the art of|artbook/i.test(cat), T.art]) ||
    // 4. éditeurs connus
    first([JEU_PUB.test(ed), T.jeu], [MANGA_PUB.test(ed), T.manga], [COMICS_PUB.test(ed), T.comics], [BD_PUB.test(ed), T.bd]) ||
    // 5. catégories plus vagues
    first([/bandes? dessin|comics|graphic novel/i.test(cat), T.bd], [/juvenile|jeunesse|enfant/i.test(cat), T.jeunesse], [/fiction|novel|roman/i.test(cat), T.roman]) ||
    // 6. rien de sûr : le type le plus courant de ta collection, signalé « à vérifier »
    { type: mostCommon(S.items.map(i => i.type).filter(Boolean)) || types()[0], guess: true });
}
export function harmonize(r) {
  // aligne sur une série déjà présente dans la collection… seulement si c'est la même édition (même éditeur)
  const { g } = findEdition(r.serie, r.editeur);
  const o = { ...r };
  if (g) { o.serie = g.serie; o.auteur = o.auteur || g.auteur; o.editeur = g.editeur || o.editeur; }
  o.type = guessType(o); o.typeGuess = !!o._typeGuess;
  delete o._cat; delete o._full; delete o._typeGuess;
  return o;
}
export async function lookupEAN(ean) {
  const merged = {};
  const sources = [];
  const fill = r => { if (!r) return; sources.push(r.src); for (const [k, v] of Object.entries(r)) if (k !== 'src' && (merged[k] === undefined || merged[k] === null || merged[k] === '') && v !== '' && v !== null && v !== undefined) merged[k] = v; };
  const [b, g] = await Promise.allSettled([bnf('bib.isbn all "' + ean + '"', 2), google('isbn:' + ean, 2)]);
  if (b.status === 'fulfilled') fill(b.value[0]);
  if (g.status === 'fulfilled') fill(g.value[0]);
  let ol = 'ok';
  if (!merged.serie) { try { fill(await openlib(ean)); } catch { ol = 'échec'; } }
  // aucune base n'a répondu : c'est le réseau, pas un livre inconnu
  if (!merged.serie && b.status === 'rejected' && g.status === 'rejected' && ol === 'échec') throw new Error('réseau');
  if (!merged.serie) return null;
  merged.ean = ean;
  merged.src = sources.join(' + ');
  return harmonize(merged);
}
