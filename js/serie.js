// Page d'une série, navigation entre pages, modification / fusion / suppression d'une série
import {
  doc, setDoc, writeBatch
} from '../firebase.js';
import { S } from './etat.js';
import { $, esc, euro, fmtSortie, isSpecial, isUpcoming, norm, slug, store, toast } from './outils.js';
import { duplicatePairs, fetching, findGroup, fs, groups, itemsRef, types, V } from './donnees.js';
import { coverHtml, eanCovers, itemCover } from './couvertures.js';
import { render, verChip, visibleGroups } from './liste.js';
import { renderStats } from './stats.js';
import { renderHome } from './accueil.js';
import { setCvClass } from './apparence.js';
import { renderAchats, renderCheck } from './achats.js';
import { fetchCatalogue } from './catalogue.js';
import { closeCam } from './scan.js';
import { tombCat, tombItem } from './synchro.js';

/* ================= page d'une série ================= */
export const justCreated = new Set(); const autoTried = new Map();
export const PAGES = { '#stats': () => renderStats(), '#achats': () => renderAchats() };
const onHome = () => !location.hash || location.hash === '#';
export const onList = () => location.hash === '#series';
export function currentSlug() { const h = decodeURIComponent(location.hash.slice(1)); return h === 'apercu' ? '§apercu' : h.startsWith('serie-') ? h.slice(6) : null; }
export function renderSerie() {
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
  const g = isPrev ? S.previewG : (sl ? groups().find(x => x.slug === sl) : null);
  if (isPrev && !S.previewG) { history.replaceState(null, '', '#series'); }
  const onPage = !!g;
  $('#sv-more').hidden = isPrev;
  document.body.classList.toggle('on-serie', onPage);
  if (isPrev) $('#sv-bulk').open = true;
  $('#sv-type-l').hidden = !isPrev;
  $('#sv-prev').hidden = !isPrev;
  $('#sv-hom').hidden = !(isPrev && S.previewG?.homonyme);
  $('#sv').hidden = !onPage;
  $('main').hidden = onPage;
  $('#dups').hidden = onPage || !duplicatePairs().length;
  $('#types').hidden = onPage;
  if (sl && !isPrev && !g && S.items.length && !justCreated.has(sl)) { history.replaceState(null, '', '#series'); }
  if (!g) return;
  const catBy = new Map((g.cat?.tomes || []).map(x => [x.t, x]));
  const nums = new Set([...g.tomes.keys()].filter(k => typeof k === 'number'));
  for (const t of catBy.keys()) nums.add(t);
  for (let i = 1; i <= g.total; i++) nums.add(i);
  let list = [...nums].sort((a, b) => a - b);
  // livres sans numéro : une case chacun (par titre), après les tomes numérotés
  const free = [...new Set([...g.tomes.keys(), ...(V('S_retired') ? [...(g.rtomes?.keys() || [])] : [])].filter(k => typeof k === 'string'))];
  list.push(...free.sort((a, b) => a.localeCompare(b, 'fr')));
  if (!V('S_unowned') && !isPrev) list = list.filter(t => g.tomes.has(t) || (V('S_retired') && g.rtomes?.has(t)));
  $('#sv-grid').classList.toggle('nocv', !V('S_cover'));
  setCvClass($('#sv-grid'));
  for (const b of document.querySelectorAll('#cvsize [data-cvs]')) b.setAttribute('aria-pressed', String(b.dataset.cvs === (S.view.cvsize || 'm')));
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
    const freeTitle = typeof t === 'string' ? ((own || g.rtomes?.get(t) || [])[0]?.titre || '') : '';
    const label = typeof t === 'number' ? 'T' + t : freeTitle ? (freeTitle.length > 22 ? freeTitle.slice(0, 21) + '…' : freeTitle) : 'Sans numéro';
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
      + (!own && typeof t === 'number' ? `<button type="button" class="have" data-have="${t}">${ret.length ? 'Je l’ai de nouveau' : 'Je l\'ai'}</button>` : '');
    const openLbl = own ? `Ouvrir la fiche du ${label}` : ret.length ? `Ouvrir la fiche du ${label} (retiré)` : `Ajouter le ${label}`;
    const full = [label, titre, autres].filter(Boolean).join(' — ');
    return `<div class="tc${own ? ' own' : ''}${soon ? ' soon' : ''}">
      ${V('S_cover') ? `<div class="tc-cvw"><button type="button" class="tc-open" data-open="${esc(String(t ?? ''))}" aria-label="${esc(openLbl)}" title="${esc(full)}">${coverHtml(srcs, label)}<span class="tc-num">${esc(label)}</span>${own ? '<span class="tc-ok" aria-hidden="true">✓</span>' : ''}${soon ? '<span class="tc-soon">À paraître</span>' : ''}</button>${luBtn}</div>`
                     : `<button type="button" class="tc-open tc-n" data-open="${esc(String(t ?? ''))}" aria-label="${esc(openLbl)}"><b>${esc(label)}</b>${own ? '<span class="tc-ok inl" aria-hidden="true">✓</span>' : ''}</button>`}
      ${info || autres || loans.length ? `<button type="button" class="tc-open tc-t" data-open="${esc(String(t ?? ''))}" tabindex="-1" title="${esc(full)}">${loans.length ? `<span class="loan-t">${esc(loans.join(', '))}</span>${info || autres ? ' · ' : ''}` : ''}${esc(info)}${info && autres ? '<br>' : ''}${autres ? `<em>${esc(autres)}</em>` : ''}</button>` : ''}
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
export function goList() {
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
$('#home').addEventListener('click', e => { e.preventDefault(); $('#q').value = ''; S.search = ''; goHome(); });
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
// déplace la liste des tomes d'une série vers son nouveau nom (et la fusionne si la série d'arrivée en a déjà une)
// réserve une adresse de série quelques secondes, le temps que les écritures arrivent
function holdSlug(sl) { if (justCreated.has(sl)) return; justCreated.add(sl); setTimeout(() => { justCreated.delete(sl); render(); }, 8000); }
async function moveCatalogue(fromSlug, toSlug, serie) {
  if (!fromSlug || !toSlug || fromSlug === toSlug) return;
  const a = S.cats.get(fromSlug); if (!a) return;
  const b = S.cats.get(toSlug);
  const byT = new Map((a.tomes || []).map(x => [x.t, x]));
  for (const x of b?.tomes || []) { const old = byT.get(x.t); byT.set(x.t, old ? { ...old, ...Object.fromEntries(Object.entries(x).filter(([, v]) => v !== '' && v !== null && v !== undefined)) } : x); }
  const merged = { ...a, ...(b || {}), serie, tomes: [...byT.values()].sort((x, y) => (x.t ?? 1e9) - (y.t ?? 1e9)), maj: Math.max(a.maj || 0, b?.maj || 0) };
  if (a.suivie || b?.suivie) merged.suivie = true;
  if (a.achatsMasque || b?.achatsMasque) merged.achatsMasque = true;
  holdSlug(toSlug); // évite de relancer une recherche des tomes pendant le déplacement
  const bt = writeBatch(fs);
  bt.set(doc(fs, 'collections', S.col.id, 'catalogue', toSlug), { ...merged, modif: Date.now() });
  bt.set(doc(fs, 'collections', S.col.id, 'catalogue', fromSlug), tombCat());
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
  if (ig) { const k = 'ign-' + S.col.id; store.set(k, [...store.get(k, []), ig.dataset.ign]); render(); }
});
let serieKey = null;
export function openSerie(key) {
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
    setDoc(doc(fs, 'collections', S.col.id, 'catalogue', nslug), { ...(cur.cat || {}), modif: Date.now(), serie, auteur: $('#sr-auteur').value.trim(), editeur: $('#sr-editeur').value.trim(), type: $('#sr-type').value, suivie: true }).catch(err => toast('Erreur (' + err.code + ').'));
    if (nslug !== cur.slug) { justCreated.add(nslug); setDoc(doc(fs, 'collections', S.col.id, 'catalogue', cur.slug), tombCat()).catch(() => {}); history.replaceState(null, '', '#serie-' + nslug); }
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
  for (let i = 0; i < g.all.length; i += 400) { const bt = writeBatch(fs); for (const it of g.all.slice(i, i + 400)) bt.set(doc(itemsRef(), it.id), tombItem()); bt.commit().catch(err => toast('Suppression impossible (' + err.code + ').')); }
  setDoc(doc(fs, 'collections', S.col.id, 'catalogue', g.slug), tombCat()).catch(() => {});
  $('#serie-dlg').close(); toast(`Série « ${g.serie} » supprimée.`);
});
