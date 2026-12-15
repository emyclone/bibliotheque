// Liste de tous les tomes d'une série (BnF, Google Books), aperçu d'une série hors collection, « Je l'ai »
import {
  doc, setDoc, writeBatch
} from '../firebase.js';
import { S } from './etat.js';
import { $, baseName, esc, frIsbn, isSpecial, pubCompatible, pubKey, mostCommon, norm, num, rangeLabel, ranges, similar, slug, store, toast } from './outils.js';
import { fetching, findEdition, findGroup, fs, groups, itemsRef, parseTomeKey, rememberSameEdition, types } from './donnees.js';
import { render } from './liste.js';
import { currentSlug, goList, justCreated, openSerie, renderSerie } from './serie.js';
import { bnfPaged, googlePaged } from './bases.js';
import { cleanItem } from './scan.js';
import { openForm } from './fiche.js';
import { editionName } from './editions.js';

/* ================= liste de tous les tomes d'une série ================= */
// le nom cherché est celui de la série sans son éventuel suffixe d'édition (« Léviathan (Ki-oon) » -> « Léviathan »)
function matchesSeries(r, g) { const b = baseName(g.serie); return [r.serie, r.serieAlt].some(n => n && (norm(n) === g.key || norm(n) === norm(b) || similar(n, b))); }
async function searchTomes(g, extra = []) {
    const name = baseName(g.serie).replace(/["\\]/g, ' ').trim();
    const [b, gg] = await Promise.allSettled([bnfPaged('bib.title all "' + name + '"'), googlePaged('intitle:"' + name + '"')]);
    const all = [...(b.status === 'fulfilled' ? b.value : []), ...(gg.status === 'fulfilled' ? gg.value : [])];
    if (b.status === 'rejected' && gg.status === 'rejected' && !extra.length) throw new Error('réseau');
    return pickTomes(g, [...all, ...extra]);
}
// choisit, pour chaque numéro de tome, la fiche la plus crédible (sans appel réseau)
function pickTomes(g, all) {
    all = all.filter(r => Number.isInteger(r.tome) && r.tome > 0 && r.tome < 400 && matchesSeries(r, g) && (!r.ean || frIsbn(r.ean)));
    // 1. pas de romans, light novels, artbooks… dans une série de BD / manga
    if (!/roman/i.test(g.type)) all = all.filter(r => !/\b(roman|novel|light novel|artbook|art book|guide officiel|fanbook|databook|anime comics|coloriage|calendrier)\b/i.test(norm(r._full || '')));
    // 2. même éditeur
    // (une fiche sans éditeur, fréquente à la BnF, doit avoir un auteur en commun : sinon c'est peut-être un homonyme)
    const aw = new Set(norm(g.auteur).split(' ').filter(w => w.length >= 3));
    const pubOk = r => r.editeur ? pubCompatible(r.editeur, g.editeur) : (!aw.size || norm(r.auteur).split(' ').some(w => aw.has(w)));
    if (pubKey(g.editeur)) { const same = all.filter(pubOk); if (same.length) all = same; }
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
export async function fetchCatalogue(g) {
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
    await setDoc(doc(fs, 'collections', S.col.id, 'catalogue', g.slug), { ...(g.cat || {}), serie: g.serie, tomes, maj: Date.now(), modif: Date.now() });
  } catch (e) {
    toast(e.code === 'permission-denied' ? 'Impossible d’enregistrer la liste des tomes : mets à jour les règles Firestore (voir le guide).' : 'Liste des tomes introuvable pour le moment (réseau ?).');
  } finally { fetching.delete(g.slug); render(); }
}
async function addTomes(g, nums) {
  const fromPreview = g === S.previewG;
  if (fromPreview) {
    g.type = $('#sv-type').value || g.type;
    justCreated.add(g.slug);
    setDoc(doc(fs, 'collections', S.col.id, 'catalogue', g.slug), { modif: Date.now(), serie: g.serie, auteur: g.auteur, editeur: g.editeur, type: g.type, tomes: g.cat?.tomes || [], maj: Date.now(), suivie: true }).catch(() => {});
  }
  const catBy = new Map((g.cat?.tomes || []).map(x => [x.t, x]));
  const todo = nums.filter(t => !g.tomes.has(t));
  if (!todo.length) { toast('Tu as déjà tous ces tomes.'); return; }
  for (let i = 0; i < todo.length; i += 400) {
    const b = writeBatch(fs);
    for (const t of todo.slice(i, i + 400)) {
      const c = catBy.get(t) || {};
      b.set(doc(itemsRef()), { ...cleanItem({ serie: g.serie, tome: t, version: 'Normale', titre: c.titre, auteur: g.auteur, editeur: g.editeur, type: g.type, prix: c.prix ?? g.prix, ean: c.ean, couv: '' }), ajout: Date.now(), maj: Date.now(), par: S.me.email });
    }
    b.commit().catch(err => toast('Erreur d’enregistrement (' + err.code + ').'));
  }
  toast(todo.length === 1 ? `T${todo[0]} ajouté à ta collection.` : `${todo.length} tomes ajoutés (${rangeLabelList(todo)}).`);
  if (fromPreview) { S.previewG = null; history.replaceState(null, '', '#serie-' + g.slug); render(); }
}
const rangeLabelList = a => ranges(a).map(rangeLabel).join(', ');
const curGroup = () => { const sl = currentSlug(); return sl === '§apercu' ? S.previewG : sl ? groups().find(x => x.slug === sl) : null; };
export async function openPreview(seed, extra) {
  // même édition déjà dans la collection : on l'ouvre ; même nom chez un autre éditeur : on montre l'aperçu
  const { g: existing, homonyme } = findEdition(seed.serie, seed.editeur);
  if (existing) { location.hash = 'serie-' + existing.slug; return; }
  // homonyme : l'aperçu prend tout de suite le nom « Série (Éditeur) », pour ne jamais toucher à la série déjà possédée
  if (homonyme && seed.editeur && homonyme.editeur) seed = { ...seed, serie: editionName(seed.serie, seed.editeur) };
  const key = norm(seed.serie);
  S.previewG = { key, slug: slug(key), serie: seed.serie, auteur: seed.auteur || '', editeur: seed.editeur || '', type: seed.type || types()[0], prix: null, tomes: new Map(), items: [], cat: null, total: 0, missing: [], special: 0, value: 0 };
  S.previewG.homonyme = homonyme && seed.editeur && homonyme.editeur ? { serie: homonyme.serie, editeur: homonyme.editeur, slug: homonyme.slug } : null;
  $('#sv-hom').innerHTML = S.previewG.homonyme ? `Tu as déjà <b>${esc(homonyme.serie)}</b> chez ${esc(homonyme.editeur)}. Cette édition-ci (${esc(seed.editeur)}) sera ajoutée à part, sous le nom <b>${esc(seed.serie)}</b> (modifiable ensuite).<br><button type="button" class="btn ghost" id="sv-hom-same">C'est la même série : ouvrir la mienne</button>` : '';
  $('#results').hidden = true;
  if (location.hash === '#apercu') render(); else location.hash = 'apercu';
  const pg = S.previewG;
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
  const g = S.previewG; if (!g) return;
  g.type = $('#sv-type').value || g.type;
  justCreated.add(g.slug);
  setDoc(doc(fs, 'collections', S.col.id, 'catalogue', g.slug), { modif: Date.now(), serie: g.serie, auteur: g.auteur, editeur: g.editeur, type: g.type, tomes: g.cat?.tomes || [], maj: Date.now(), suivie: true })
    .catch(err => toast(err.code === 'permission-denied' ? 'Ajout refusé : mets à jour les règles Firestore (voir le guide).' : 'Erreur d’enregistrement (' + err.code + ').'));
  S.previewG = null; history.replaceState(null, '', '#serie-' + g.slug); render();
  toast(`« ${g.serie} » ajoutée à ta collection, sans tome pour l'instant. Coche tes tomes quand tu veux.`);
});
$('#sv-all').addEventListener('click', () => { const g = S.previewG; if (!g?.cat?.tomes?.length) return; addTomes(g, g.cat.tomes.map(x => x.t)); });
$('#sv-back').addEventListener('click', () => goList());
$('#sv-more-btn').addEventListener('click', e => { e.stopPropagation(); const o = !$('#sv-more').classList.contains('open'); $('#sv-more').classList.toggle('open', o); $('#sv-more-btn').setAttribute('aria-expanded', String(o)); });
document.addEventListener('click', e => { if (!e.target.closest('#sv-more')) { $('#sv-more').classList.remove('open'); $('#sv-more-btn').setAttribute('aria-expanded', 'false'); } });
for (const id of ['#sv-refresh', '#sv-edit', '#sv-other']) $(id).addEventListener('click', () => $('#sv-more').classList.remove('open'));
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
    const t = parseTomeKey(op.dataset.open);
    const own = (g.tomes.get(t) || []).slice().sort((a, b) => (isSpecial(a.version) ? 1 : 0) - (isSpecial(b.version) ? 1 : 0));
    const it = own[0] || (g.rtomes?.get(t) || [])[0];
    if (it) { openForm(it, { mode: 'edit', id: it.id }, own.length > 1 ? `Tu as ${own.length} versions de ce tome : les autres s'ouvrent depuis leur bouton sous la couverture.` : ''); return; }
    const c = (g.cat?.tomes || []).find(x => x.t === t) || {};
    openForm({ serie: g.serie, auteur: g.auteur, editeur: g.editeur, type: g.type, tome: typeof t === 'number' ? t : null, version: 'Normale', titre: c.titre || '', prix: c.prix ?? g.prix ?? '', ean: c.ean || '' }, { mode: 'new' },
      'Tu n’as pas encore ce tome : vérifie les infos puis « Enregistrer » pour l’ajouter.' + (c.ean ? ' Si tu as le livre en main, compare le code EAN avec celui du livre.' : ''));
    return;
  }
  const lu = e.target.closest('[data-lu]');
  if (lu) { const t = lu.dataset.lu === '' ? null : Number(lu.dataset.lu); const own = g.tomes.get(t) || []; setLu(own, !own.every(i => i.lu)); return; }
  const h = e.target.closest('[data-have]');
  if (h) { h.disabled = true; addTomes(g, [Number(h.dataset.have)]); return; }
  const v = e.target.closest('[data-id]');
  if (v) { const it = S.items.find(i => i.id === v.dataset.id); if (it) openForm(it, { mode: 'edit', id: it.id }); return; }
  const a = e.target.closest('[data-add]');
  if (a) { const t = a.dataset.tome; const c = (g.cat?.tomes || []).find(x => x.t === Number(t)); openForm({ serie: g.serie, auteur: g.auteur, editeur: g.editeur, type: g.type, tome: t === '' ? null : Number(t), version: 'Normale', prix: g.prix ?? '' }, { mode: 'new' }, 'Nouvelle version de ce tome : indique laquelle (Collector, Édition limitée…).' + (c?.autres?.length ? ' Connues : ' + c.autres.join(', ') + '.' : '')); }
});
$('#sv-hom').addEventListener('click', e => {
  if (!e.target.closest('#sv-hom-same')) return;
  const h = S.previewG?.homonyme; if (!h) return;
  rememberSameEdition(h.serie, S.previewG.editeur);
  location.hash = 'serie-' + h.slug;
});
