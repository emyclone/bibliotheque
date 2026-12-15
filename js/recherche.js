// Barre de recherche : scannette, titre, résultats
import { S } from './etat.js';
import { $, baseName, esc, frIsbn, isbnRegistrant, fuzzyScore, mostCommon, norm, pubCompatible, pubKey, similar, STOP, store, toast } from './outils.js';
import { didYouMean, findEdition, findGroup, groups, rememberSeries } from './donnees.js';
import { coverHtml, eanCovers } from './couvertures.js';
import { render } from './liste.js';
import { onList } from './serie.js';
import { openPreview } from './catalogue.js';
import { BD_PUB, bnf, COMICS_PUB, google, guessType, harmonize, JEU_PUB, MANGA_PUB } from './bases.js';
import { addToLot, inCollection, lotLabel } from './scan.js';
import { openForm } from './fiche.js';

/* ================= barre : scannette / titre ================= */
/* ----- lecture de la saisie : mots utiles, numéro de tome éventuel (« naruto 12 », « naruto t12 ») ----- */
// mots qui décrivent le type de livre : ils aident au classement mais ne sont pas cherchés dans les titres
const KIND_WORDS = { roman: 'Roman', romans: 'Roman', novel: 'Roman', ln: 'Roman', manga: 'Manga', mangas: 'Manga', manhwa: 'Manga', bd: 'BD', comics: 'Comics', comic: 'Comics', jeunesse: 'Jeunesse', jdr: 'Jeu' };
// éditeurs de manga / BD courants, sous forme compacte (comme pubKey)
const PUB_WORDS = ['kana', 'pika', 'glenat', 'kioon', 'kurokawa', 'dargaud', 'dupuis', 'casterman', 'delcourt', 'panini', 'urban', 'mangetsu', 'akata', 'doki', 'kaze', 'kmics', 'kbooks', 'asuka', 'ototo', 'meian', 'soleil', 'bamboo', 'lombard', 'tonkam', 'noeve', 'nobinobi', 'vega', 'komikku', 'crunchyroll', 'hachette'];
const knownPubs = () => [...new Set(S.items.map(i => pubKey(i.editeur)).filter(k => k.length >= 3))];
function parseQuery(text) {
  const n = norm(text);
  let words = n.split(' ').filter(Boolean), tome = null, explicit = false;
  // numéro de tome en fin de saisie (« naruto 12 », « naruto t12 »)
  const m = n.match(/^(.*?)\s+(?:(t|tome|vol|volume|n|no)\s*)?0*(\d{1,3})$/);
  if (m && m[1].split(' ').some(w => !STOP.has(w) && !/^\d+$/.test(w))) { tome = +m[3]; explicit = !!m[2]; words = m[1].split(' ').filter(Boolean); }
  // « pika », « ki-oon », « roman » : filtres doux, retirés des mots cherchés (sauf s'il ne reste rien)
  const pubs = new Set([...knownPubs(), ...PUB_WORDS]), kinds = [], pubWords = [], rest = [];
  for (let k = 0; k < words.length; k++) {
    const w = words[k], two = w + (words[k + 1] || '');
    if (KIND_WORDS[w]) { kinds.push(KIND_WORDS[w]); continue; }
    if (words[k + 1] && pubs.has(two)) { pubWords.push(two); k++; continue; }   // « ki oon » -> kioon
    if (pubs.has(w)) { pubWords.push(w); continue; }
    rest.push(w);
  }
  if (rest.length) words = rest; else { kinds.length = 0; pubWords.length = 0; }
  const sig = words.filter(w => !STOP.has(w));
  return { text, words, sig: sig.length ? sig : words, tome, explicit, kinds, pubWords, partial: !/\s$/.test(text) };
}

/* ----- interrogation des bases : chaque source s'affiche dès qu'elle répond ----- */
const cache = new Map();   // saisie normalisée -> { t, records }
let token = 0;
// Google limite le nombre de recherches : après un refus, on le laisse se reposer quelques minutes
let googleRest = 0;
const googleOk = () => Date.now() > googleRest;
const recKey = r => r.ean || [norm(r.serie), r.tome ?? '', norm(r.titre), norm(r.editeur), r.src].join('|');
function sourcesFor(q) {
  const sig = q.sig, qs = sig.join(' ');
  const last = q.partial ? sig[sig.length - 1] : '';
  const titleBnf = [...(last ? sig.slice(0, -1) : sig), last && last.length >= 3 ? last + '*' : last].filter(Boolean).join(' ');
  // BnF : livres en français, publiés depuis 1970 (sinon les vieux ouvrages et les traductions étrangères noient tout)
  const FR = ` and (bib.language any "fre") and (bib.publicationdate >= 1970)`;
  const main = `((bib.title all "${titleBnf}") or (bib.author all "${qs}"))` + FR;
  const out = [['BnF', () => bnf(main, 50)], ['BnF', () => bnf(main, 50, 51)]];   // 2 pages : un mot courant (« leviathan ») a beaucoup de fiches
  // mots longs : la BnF cherche aussi leur début, au cas où ils contiendraient une faute (« leviatan » -> « levia* »)
  for (const w of sig.filter(w => w.length >= 6).slice(0, 2)) {
    const stem = w.slice(0, Math.max(4, Math.ceil(w.length * 0.6)));
    out.push(['BnF', () => bnf(`(bib.title all "${sig.map(x => x === w ? stem + '*' : x).join(' ')}")` + FR, 50)]);
  }
  if (googleOk()) {
    // une seule recherche Google « souple » (titre, auteur, éditeur), + le numéro de tome s'il y en a un
    out.push(['Google Books', () => google(qs + (q.tome ? ' ' + q.tome : ''), 40)]);
    // la même, limitée aux catégories comics / manga / BD de Google : fait remonter les séries noyées sous les romans
    out.push(['Google Books', () => google(qs + ' subject:comics', 40)]);
    // dernier mot peut-être pas fini (« chroni ») : Google cherche aussi sans lui
    if (last && sig.length >= 2) out.push(['Google Books', () => google(sig.slice(0, -1).join(' '), 40)]);
  }
  return out;
}
// rattrapage des fautes : chaque mot long est remplacé par son début (« leviatan » -> « levia* »)
// et, pour plusieurs mots, Google sans chacun des mots à tour de rôle (l'un d'eux contient peut-être la faute)
function rescueFor(q) {
  const out = [];
  // mots de 5 lettres (les plus longs sont déjà traités dans la première vague)
  for (const w of q.sig.filter(w => w.length === 5).slice(0, 2)) out.push(['BnF', () => bnf(`(bib.title all "${q.sig.map(x => x === w ? w.slice(0, 4) + '*' : x).join(' ')}") and (bib.language any "fre") and (bib.publicationdate >= 1970)`, 50)]);
  if (q.sig.length >= 2 && googleOk()) for (const skip of q.sig.slice(0, 2)) out.push(['Google Books', () => google(q.sig.filter(w => w !== skip).join(' '), 40)]);
  return out;
}

/* ----- regroupement par édition : même série (ou presque) ET même éditeur ----- */
const KINDS = ['Manga', 'BD', 'Comics', 'Roman', 'Jeunesse', 'Jeu', 'Autre'];
// début d'ISBN = éditeur, d'après les plages officielles (longueur du code éditeur variable : 2 à 7 chiffres)
const isbnPub = ean => isbnRegistrant(ean);
// nettoie les erreurs fréquentes des bases, puis complète l'éditeur manquant d'après l'ISBN
function cleanRecords(records) {
  const out = records.map(r => {
    const o = { ...r };
    // « éditeur » = nom de la série : erreur de saisie (vu chez Google pour Léviathan / Kmics)
    if (o.editeur && [o.serie, ...(o.names || [])].some(n => n && norm(n) === norm(o.editeur))) o.editeur = '';
    return o;
  });
  const by = new Map();
  for (const x of [...S.items, ...out]) { const k = isbnPub(x.ean); if (k && x.editeur) (by.get(k) || by.set(k, []).get(k)).push(x.editeur); }
  for (const o of out) if (!o.editeur) { const k = isbnPub(o.ean); if (by.has(k)) o.editeur = mostCommon(by.get(k)); }
  return out;
}
// mots d'auteur significatifs (4 lettres et plus : « Lee » ou « Noh » seuls ne suffisent pas à relier deux livres)
const authorWords = text => norm(text).split(' ').filter(w => w.length >= 4);
const authorsOf = rs => new Set(rs.flatMap(r => authorWords(r.auteur)));

// 1. ressemblance d'une fiche avec la saisie : le nom de la série compte pleinement,
//    un mot trouvé seulement dans le titre d'un tome ou un sous-titre beaucoup moins
//    (sinon « Special Branch » remonte pour « leviathan » parce qu'un de ses tomes s'appelle ainsi)
function recordScore(r, qs) {
  return Math.max(
    fuzzyScore(qs, [r.serie, r.serieAlt, ...(r.names || [])].join(' ')),
    fuzzyScore(qs, [r.serie, r.auteur, r.editeur].join(' ')) * 0.95,
    fuzzyScore(qs, [r.titre, r._full].join(' ')) * 0.6);
}

// 2. regroupement : même nom (ou presque) + éditeurs compatibles + auteur commun
function groupRecords(records, qs) {
  const eds = [];
  for (const r of records) {
    if (!r.serie) continue;
    // seulement les livres édités en français : ISBN 978-2 / 979-10 (une fiche BnF sans ISBN est déjà filtrée sur la langue)
    if (r.ean ? !frIsbn(r.ean) : r.src !== 'BnF') continue;
    const sc = recordScore(r, qs); if (sc < 0.35) continue;
    const name = r.serieAlt && norm(r.serieAlt).includes(norm(r.serie)) && records.some(x => x !== r && norm(x.serie) === norm(r.serieAlt)) ? r.serieAlt : r.serie;
    const ra = authorWords(r.auteur);
    // auteur commun ; si l'un des deux n'a aucun auteur connu, on ne peut pas trancher : on accepte seulement si les deux éditeurs sont connus
    // (même éditeur mais auteurs différents : deux livres différents, ex. deux « Léviathan » chez le même éditeur)
    const sameAuthor = e => { const s2 = authorsOf(e.rs); return !ra.length || !s2.size ? !!(e.editeur && r.editeur) : ra.some(w => s2.has(w)); };
    let ed = eds.find(e => (e.key === norm(name) || similar(e.serie, name)) && (e.editeur && r.editeur ? pubCompatible(e.editeur, r.editeur) : true) && sameAuthor(e));
    if (!ed) { ed = { key: norm(name), serie: name, editeur: '', rs: [], score: 0 }; eds.push(ed); }
    ed.rs.push(r); ed.score = Math.max(ed.score, sc);
    if (!ed.editeur && r.editeur) ed.editeur = r.editeur;
  }
  return eds;
}

// 3. éditeur inconnu (fréquent à la BnF) : rattaché à l'édition au nom proche qui a un auteur en commun
function attachOrphans(eds) {
  for (const e of eds.filter(x => !x.editeur)) {
    const mine = authorsOf(e.rs); if (!mine.size) continue;
    const close = x => x.key === e.key || similar(x.serie, e.serie) || x.key.startsWith(e.key + ' ') || e.key.startsWith(x.key + ' ');
    const into = eds.filter(x => x !== e && x.editeur && close(x) && [...authorsOf(x.rs)].some(w => mine.has(w))).sort((a, b) => b.rs.length - a.rs.length)[0];
    if (into) { into.rs.push(...e.rs); into.score = Math.max(into.score, e.score); e.rs = []; }
  }
  return eds.filter(x => x.rs.length);
}

// 4. description d'une édition : nom, éditeur, auteurs, tomes, années, type, place dans ta collection
function describe(e, q) {
  const rs = e.rs, tomes = new Set(rs.filter(r => Number.isInteger(r.tome) && r.tome > 0).map(r => r.tome));
  let years = rs.map(r => +(String(r.sortie || '').match(/\d{4}/) || [0])[0]).filter(y => y > 1900).sort((a, b) => a - b);
  // une date très éloignée des autres est une erreur de fiche (ex. 1979 au milieu de 2021–2026)
  if (years.length >= 3) { const med = years[years.length >> 1]; years = years.filter(y => Math.abs(y - med) <= 15); }
  const ed = {
    ...e, serie: mostCommon(rs.map(r => r.serie === e.serie || norm(r.serie) === e.key ? r.serie : e.serie)) || e.serie,
    editeur: mostCommon(rs.map(r => r.editeur)), auteur: mostCommon(rs.map(r => r.auteur)), tomes,
    y1: years.length ? Math.min(...years) : 0, y2: years.length ? Math.max(...years) : 0,
    first: rs.filter(r => r.ean).sort((a, b) => (a.tome ?? 999) - (b.tome ?? 999))[0] || rs[0],
  };
  ed.kind = kindOf(ed);
  // déjà dans ta collection ? (sans éditeur, il faut aussi un auteur en commun ; ni éditeur ni auteur : impossible de savoir)
  const names = [...new Set([ed.serie, ...rs.flatMap(r => r.names || [r.serie])])];
  const aw = new Set(authorWords(ed.auteur));
  const okAuthor = g => ed.editeur || (aw.size > 0 && (!g.auteur || authorWords(g.auteur).some(w => aw.has(w))));
  ed.mine = names.map(n => findEdition(n, ed.editeur).g).find(g => g && okAuthor(g)) || null;
  if (ed.mine) ed.serie = ed.mine.serie;   // affichée sous le nom qu'elle a dans ta collection
  // un livre seul : on garde sa meilleure fiche (avec code EAN, la plus récente)
  if (!tomes.size) ed.best = [...rs].sort((a, b) => (b.ean ? 1 : 0) - (a.ean ? 1 : 0) || String(b.sortie || '').localeCompare(String(a.sortie || '')))[0];
  // numéro demandé : seulement si le titre ne finit pas lui-même par ce nombre (« Kaiju n°8 »)
  ed.tomeAsked = q.tome && !new RegExp('\\b0*' + q.tome + '$').test(ed.key) ? q.tome : null;
  return ed;
}

// 5. classement : ressemblance + bonus (récent, éditeur connu, série, dans ta collection, éditeur tapé…)
function rank(ed, q) {
  const n = ed.tomes.size;
  const recent = ed.y2 >= 2000 ? 0.1 : ed.y2 && ed.y2 < 1970 ? -0.25 : 0;
  // éditeurs de manga / BD / comics, et surtout ceux de ta collection : remontés devant les romans et essais
  const known = (MANGA_PUB.test(ed.editeur) || BD_PUB.test(ed.editeur) || COMICS_PUB.test(ed.editeur) ? 0.15 : 0) + (knownPubs().includes(pubKey(ed.editeur)) ? 0.1 : 0);
  const longTitle = ed.serie.length > 70 ? -0.2 : 0;
  // éditeur tapé dans la recherche (« leviathan ki-oon ») : prime sur tout le reste ; type tapé (« roman ») : petit bonus
  const wanted = (q.pubWords.some(w => pubKey(ed.editeur).includes(w)) ? 0.5 : 0) + (q.kinds.includes(ed.kind) || q.kinds.some(k => k === 'Roman' && ed.rs.some(r => /roman|novel/i.test((r._full || '') + ' ' + (r._cat || '')))) ? 0.15 : 0);
  const exactName = ed.key === norm(q.sig.join(' ')) || norm(baseName(ed.serie)) === norm(q.words.join(' ')) ? 0.15 : 0;
  return ed.score + recent + known + longTitle + wanted + exactName + (n ? 0.1 : 0) + Math.min(0.15, n * 0.01) + (ed.mine ? 0.3 : 0) + (ed.tomeAsked && ed.tomes.has(ed.tomeAsked) ? 0.1 : 0);
}

// toutes les étapes : fiches -> éditions classées
function editions(records, q) {
  const qs = q.sig.join(' ');
  const out = attachOrphans(groupRecords(cleanRecords(records), qs)).map(e => describe(e, q));
  for (const ed of out) ed.rank = rank(ed, q);
  out.sort((a, b) => b.rank - a.rank || b.tomes.size - a.tomes.size);
  // on garde ce qui ressemble vraiment, par rapport au meilleur résultat (évite « Chroniques de Lodoss » pour « warcraft chroniques »)
  const best = Math.max(0, ...out.map(e => e.score));
  const good = out.filter(e => e.score >= Math.max(0.5, best - 0.3));
  return good.length ? good : out;
}
// type approximatif, pour les pastilles : d'abord ce que dit ta collection pour cet éditeur
function kindOf(ed) {
  const own = pubKey(ed.editeur) ? S.items.filter(i => pubKey(i.editeur) && pubCompatible(i.editeur, ed.editeur)) : [];
  if (own.length >= 2) return mostCommon(own.map(i => i.type));
  const cat = ed.rs.map(r => r._cat || '').join(' ');
  if (MANGA_PUB.test(ed.editeur)) return 'Manga';
  if (/comics|graphic novel/i.test(cat)) return COMICS_PUB.test(ed.editeur) ? 'Comics' : 'BD';
  if (/juvenile/i.test(cat)) return 'Jeunesse';
  if (COMICS_PUB.test(ed.editeur)) return 'Comics';
  if (BD_PUB.test(ed.editeur)) return 'BD';
  if (JEU_PUB.test(ed.editeur) || /games/i.test(cat)) return 'Jeu';
  if (/fiction|novel/i.test(cat)) return 'Roman';
  return 'Autre';
}

/* ----- affichage ----- */
let cur = null;           // { q, eds, kind, more, pending, failed }
const LIMIT = 8;
function renderResults() {
  if (!cur) return;
  const { q, pending } = cur;
  const all = cur.eds;
  const kinds = KINDS.map(k => [k, all.filter(e => e.kind === k).length]).filter(([k, n]) => n).concat(
    [...new Set(all.map(e => e.kind))].filter(k => !KINDS.includes(k)).map(k => [k, all.filter(e => e.kind === k).length]));
  if (cur.kind !== 'Tout' && !kinds.some(([k]) => k === cur.kind)) cur.kind = 'Tout';
  const eds = cur.kind === 'Tout' ? all : all.filter(e => e.kind === cur.kind);
  const shown = cur.more ? eds : eds.slice(0, LIMIT);
  const wait = pending.size ? ` <span class="res-wait">· ${[...pending].join(', ')} en cours…</span>` : '';
  $('#res-h').innerHTML = esc(all.length ? (cur.fixed ? `Éditions trouvées pour « ${cur.fixed} » (tu as tapé « ${q.text.trim()} »)` : `Éditions trouvées pour « ${q.text.trim()} »`) : pending.size ? `Recherche « ${q.text.trim()} »` : `Rien trouvé pour « ${q.text.trim()} »`) + wait;
  const chips = kinds.length > 1 ? `<div class="res-kinds" role="group" aria-label="Filtrer par type">${[['Tout', all.length], ...kinds].map(([k, n]) => `<button type="button" class="chip" data-kind="${esc(k)}" aria-pressed="${cur.kind === k}">${esc(k)} <span>${n}</span></button>`).join('')}</div>` : '';
  const dym = cur.dym ? `<button type="button" class="res dym" data-dym="${esc(cur.dym)}">Tu voulais dire <b>${esc(cur.dym)}</b> ?</button>` : '';
  const rows = shown.map(e => {
    const i = all.indexOf(e), n = e.tomes.size, ts = [...e.tomes].sort((a, b) => a - b);
    // nombre de tomes trouvés ici (la liste complète arrive en ouvrant l'édition)
    const what = !n ? 'Livre unique' : ts[ts.length - 1] === n ? `${n} tome${n > 1 ? 's' : ''}` : `Série, jusqu'au T${ts[ts.length - 1]} au moins`;
    const years = e.y1 ? (e.y2 > e.y1 ? `${e.y1}–${e.y2}` : `${e.y1}`) : '';
    const asked = e.tomeAsked ? (e.tomes.has(e.tomeAsked) ? `<span class="res-t">T${e.tomeAsked} trouvé</span>` : '') : '';
    return `<button type="button" class="ed" data-ed="${i}">${coverHtml([...eanCovers(e.first?.ean), e.first?.couv], e.serie.slice(0, 2), 'cv mini')}
      <span class="ed-b"><span class="ed-t">${esc(e.serie)}${e.mine ? ' <span class="ed-mine">Dans ma collection</span>' : ''}</span>
      <span class="ed-s">${esc([e.editeur, e.auteur].filter(Boolean).join(' · '))}</span>
      <span class="ed-s">${esc([what, years, e.kind !== 'Autre' ? e.kind : ''].filter(Boolean).join(' · '))}${asked ? ' · ' + asked : ''}</span></span></button>`;
  }).join('');
  const more = !cur.more && eds.length > LIMIT ? `<button type="button" class="res more-res" data-more>Afficher les ${eds.length - LIMIT} autres éditions</button>` : '';
  const quota = cur.quota || !googleOk() ? `<p class="res-note">Google Books limite les recherches pour le moment : résultats de la BnF seulement, pendant quelques minutes.${S.gkey ? '' : ' Astuce : une clé Google Books gratuite (Réglages → Collection) évite la plupart de ces limites.'}</p>` : '';
  const lost = cur.lost.size && !pending.size ? `<p class="res-note">${esc([...cur.lost].join(' et '))} n’a pas répondu à temps : résultats peut-être incomplets. Appuie sur Entrée pour relancer la recherche.</p>` : '';
  const empty = !all.length && !pending.size ? `<p class="res-empty muted">${cur.failed ? 'Recherche impossible pour le moment (réseau ?). Réessaie dans un instant.' : 'Vérifie l’orthographe, essaie un seul mot du titre ou le nom de l’auteur, ou crée la fiche à la main.'}</p>` : '';
  // d'où viennent les résultats (aide à comprendre un résultat manquant)
  const src = !pending.size && Object.keys(cur.got).length ? `<p class="res-src">Sources : ${Object.entries(cur.got).map(([k, v]) => `${esc(k)} ${v} fiche${v > 1 ? 's' : ''}`).join(' · ')}${[...cur.lost].map(k => ` · ${esc(k)} : pas de réponse`).join('')}</p>` : '';
  $('#res-list').innerHTML = quota + lost + dym + chips + rows + more + empty + src;
}

/* ----- lancement d'une recherche ----- */
async function titleSearch(text) {
  const q = parseQuery(text);
  if (!q.sig.length) return;
  const my = ++token, ck = q.sig.join(' ') + (q.partial ? '…' : '');
  $('#results').hidden = false;
  cur = { q, eds: [], kind: 'Tout', more: false, pending: new Set(), failed: false, dym: null, lost: new Set(), got: {} };
  const hit = cache.get(ck);
  if (hit && Date.now() - hit.t < 10 * 60e3) { cur.got = { ...(hit.got || {}) }; cur.eds = editions(hit.records, q); finish(hit.records); return; }
  const records = new Map();
  const add = list => {
    for (const r of list) {
      const k = recKey(r), old = records.get(k);
      if (!old) { records.set(k, { ...r, names: [r.serie, r.serieAlt].filter(Boolean) }); continue; }
      for (const [f, v] of Object.entries(r)) if ((old[f] === '' || old[f] === null || old[f] === undefined) && v !== '' && v !== null && v !== undefined) old[f] = v;
      for (const n of [r.serie, r.serieAlt]) if (n && !old.names.includes(n)) old.names.push(n);
    }
  };
  const run = async srcs => {
    srcs.forEach(([n]) => cur.pending.add(n));
    let ok = 0;
    await Promise.all(srcs.map(async ([n, f]) => {
      try { const r = await f(); if (my !== token) return; add(r); ok++; cur.got[n] = (cur.got[n] || 0) + r.length; }
      catch (e) {
        if (/429|403/.test(e.message) && n === 'Google Books') { googleRest = Date.now() + 3 * 60e3; if (my === token) cur.quota = true; }
        else if (my === token) cur.lost.add(n);   // pas de réponse (délai dépassé, réseau…) : résultats peut-être incomplets
      }
      finally {
        if (my !== token) return;
        if (!srcs.some(([m, g]) => m === n && g !== f && !g.done)) cur.pending.delete(n);
        f.done = true;
        cur.eds = editions([...records.values()], q); renderResults();
      }
    }));
    return ok;
  };
  renderResults();
  const ok = await run(sourcesFor(q));
  if (my !== token) return;
  // peu de résultats qui ressemblent : on tente le rattrapage des fautes
  if (!cur.eds.some(e => e.score >= 0.75)) { const more = rescueFor(q); if (more.length) await run(more); if (my !== token) return; }
  {
    // le meilleur résultat porte un nom proche mais différent (« leviatan » -> « Leviathan ») : on relance avec ce nom-là
    const qs = q.sig.join(' '), exact = cur.eds.some(e => fuzzyScore(qs, baseName(e.serie)) === 1);
    const typing = e => q.partial && parseQuery(baseName(e.serie) + ' ').sig.join(' ').startsWith(qs);   // mot pas fini : ce n'est pas une faute
    const best = !exact && cur.eds.find(e => e.score >= 0.6 && e.tomes.size && !typing(e) && fuzzyScore(qs, baseName(e.serie)) < 1);
    const fixed = best && parseQuery(baseName(best.serie) + ' ');
    if (fixed && fixed.sig.join(' ') !== q.sig.join(' ') && fixed.sig.length <= q.sig.length + 1) {
      cur.fixed = baseName(best.serie);
      await run(sourcesFor(fixed)); if (my !== token) return;
    }
  }
  cur.failed = !ok && !records.size;
  if (records.size && !cur.lost.size) { cache.set(ck, { t: Date.now(), records: [...records.values()], got: { ...cur.got } }); if (cache.size > 20) cache.delete(cache.keys().next().value); }
  finish([...records.values()]);
  function finish(list) {
    cur.pending.clear();
    rememberSeries(cur.eds.filter(e => e.tomes.size).slice(0, 5).map(e => e.serie));   // pour les suggestions sous la barre
    if (!cur.eds.some(e => e.score >= 0.75)) { const d = didYouMean(text); if (d && !cur.eds.some(e => norm(e.serie) === norm(d))) cur.dym = d; }
    renderResults();

  }
}
let liveT = null;
// recherche en direct pendant la frappe (pause de 0,6 s, au moins 3 lettres)
function liveSearch(v) {
  clearTimeout(liveT);
  const t = v.trim();
  if (t.length < 3 || /^\d[\d\s-]*$/.test(t)) return;
  liveT = setTimeout(() => { if ($('#q').value === v) titleSearch(v); }, 600);
}

// « naruto 12 » : une fois la page de la série ouverte, on montre le tome 12
function flashTome(n, tries = 15) {
  setTimeout(() => {
    const b = document.querySelector(`#sv-grid [data-open="${n}"]`);
    if (!b) { if (tries) flashTome(n, tries - 1); return; }
    const t = b.closest('.tc'); t.classList.add('flash'); t.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setTimeout(() => t.classList.remove('flash'), 4000);
  }, 200);
}
$('#res-list').addEventListener('click', e => {
  const k = e.target.closest('[data-kind]');
  if (k) { cur.kind = k.dataset.kind; cur.more = false; renderResults(); return; }
  if (e.target.closest('[data-more]')) { cur.more = true; renderResults(); return; }
  const dy = e.target.closest('[data-dym]');
  if (dy) { const n = dy.dataset.dym; $('#q').value = n; S.search = n; render(); const g = findGroup(n); if (g) { $('#results').hidden = true; location.hash = 'serie-' + g.slug; } else titleSearch(n); return; }
  const b = e.target.closest('[data-ed]'); if (!b || !cur) return;
  const ed = cur.eds[+b.dataset.ed]; if (!ed) return;
  if (ed.tomeAsked && ed.tomes.has(ed.tomeAsked)) flashTome(ed.tomeAsked);
  if (ed.mine) { $('#results').hidden = true; location.hash = 'serie-' + ed.mine.slug; return; }
  if (ed.tomes.size) {
    const rs = ed.rs.map(r => ({ ...r, serie: ed.serie }));
    openPreview({ serie: ed.serie, editeur: ed.editeur, auteur: ed.auteur, type: guessType({ ...ed.first, serie: ed.serie, editeur: ed.editeur }) }, rs);
    return;
  }
  const r = harmonize({ ...ed.best });
  const dup = r.ean && inCollection(r.ean).length;
  const { serieAlt, homonyme, ...clean } = r;
  openForm({ ...clean, version: r.version || 'Normale' }, { mode: 'new' }, (dup ? 'Attention : ce code EAN est déjà dans ta collection. ' : '') + 'Infos trouvées via ' + r.src + ' : vérifie-les avant d’enregistrer.');
});
$('#res-close').addEventListener('click', () => { $('#results').hidden = true; });
$('#res-manual').addEventListener('click', () => { const v = $('#q').value.trim(); const g = findGroup(v); openForm(g ? { serie: g.serie, auteur: g.auteur, editeur: g.editeur, type: g.type, tome: g.next } : { serie: v }); });

$('#bar').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('#q').value.trim(); if (!v) return;
  const d = v.replace(/[\s-]/g, '');
  if (/^\d{8,13}$/.test(d)) { $('#q').value = ''; S.search = ''; render(); const r = addToLot(d); if (r && r.status === 'doublon') toast('Déjà dans ta collection : ' + lotLabel(r) + ' (' + (r.data.version || 'Normale') + ')'); return; }
  const exact = groups().find(g => g.key === norm(v));
  if (exact) { $('#q').value = ''; S.search = ''; location.hash = 'serie-' + exact.slug; return; }
  clearTimeout(liveT); titleSearch(v);
});
let typeT = null;
$('#q').addEventListener('input', () => {
  const v = $('#q').value; S.search = /^\d[\d\s-]*$/.test(v.trim()) ? '' : v;
  if (S.search.trim() && !onList()) { history.pushState(null, '', '#series'); window.scrollTo(0, 0); }
  // on attend une courte pause dans la frappe avant de refaire la liste
  clearTimeout(typeT);
  if (!S.search.trim()) render(); else typeT = setTimeout(render, 120); // vider la recherche : liste complète tout de suite
  liveSearch(v);
});
$('#new-btn').addEventListener('click', () => openForm({}));
$('#types').addEventListener('click', e => { const b = e.target.closest('[data-type]'); if (!b) return; S.filterType = b.dataset.type; render(); });
// page d'une série : « Chercher d'autres éditions » lance la recherche sur son titre (sans suffixe d'éditeur)
$('#sv-other').addEventListener('click', () => {
  const sl = location.hash.startsWith('#serie-') ? location.hash.slice(7) : '';
  const g = groups().find(x => x.slug === sl); if (!g) return;
  const t = baseName(g.serie); $('#q').value = t; window.scrollTo(0, 0); titleSearch(t + ' ');
});
