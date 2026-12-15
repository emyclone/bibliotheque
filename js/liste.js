// Liste des séries : affichage, tri, filtre, livres prêtés
import {
  doc, updateDoc
} from '../firebase.js';
import { S } from './etat.js';
import { $, esc, euro, fmtSortie, frDate, isSpecial, norm, rangeLabel, ranges, STOP, toast, wordScore } from './outils.js';
import { active, duplicatePairs, groups, itemsRef, knownSeries, types, V, versions } from './donnees.js';
import { coverHtml, itemCover } from './couvertures.js';
import { setCvClass } from './apparence.js';
import { currentSlug, renderSerie } from './serie.js';
import { saveView } from './reglages.js';

/* ================= affichage collection ================= */
export function renderTypes() {
  const present = new Set(S.items.map(i => i.type));
  const list = ['Tous', ...types(), ...[...present].filter(t => t && !types().includes(t))];
  $('#types').innerHTML = list.map(t => `<button type="button" class="chip" data-type="${esc(t)}" aria-pressed="${t === S.filterType}">${esc(t)}</button>`).join('');
  $('#f-type').innerHTML = [...new Set([...types(), ...present])].filter(Boolean).map(t => `<option>${esc(t)}</option>`).join('');
}
export function verChip(it) {
  const v = it.version || 'Normale';
  const bits = [v, it.retire ? it.retire : (V('S_price') && S.view.cvsize !== 's' ? euro(it.prix) : '')].filter(Boolean);
  const tip = [v, euro(it.prix), it.retire, it.prete ? 'Prêté' + (it.pretA ? ' à ' + it.pretA : '') : '', it.lu ? 'Lu' : ''].filter(Boolean).join(' · ');
  return `<button type="button" class="vs${isSpecial(v) ? ' special' : ''}${it.retire ? ' ret' : ''}${it.prete ? ' loan' : ''}" data-id="${esc(it.id)}" title="${esc(tip + ' — ouvrir la fiche')}">${esc(bits.join(' '))}</button>`;
}
export function render() {
  const gs = groups();
  $('#s-series').textContent = gs.length;
  const act = active();
  $('#s-val').parentElement.hidden = !V('H_value');
  $('#s-vols').textContent = act.length;
  $('#s-val').textContent = euro(act.reduce((s, i) => s + (typeof i.prix === 'number' ? i.prix : 0), 0)) || '0 €';
  $('#dl-version').innerHTML = [...new Set([...versions(), ...S.items.map(i => i.version).filter(Boolean)])].map(v => `<option value="${esc(v)}"></option>`).join('');
  renderLoans();
  $('#dl-series').innerHTML = gs.map(g => `<option value="${esc(g.serie)}"></option>`).join('');
  $('#dl-known').innerHTML = knownSeries().slice(0, 300).map(n => `<option value="${esc(n)}"></option>`).join('');
  $('#dl-editeur').innerHTML = [...new Set(S.items.map(i => i.editeur).filter(Boolean))].sort().map(e => `<option value="${esc(e)}"></option>`).join('');
  renderTypes();

  const shown = visibleGroups(gs);
  $('#sort').value = S.view.sort || 'az';
  $('#only-unread').setAttribute('aria-pressed', String(!!S.view.unread));
  $('#list-count').textContent = gs.length ? `${shown.length} série${shown.length > 1 ? 's' : ''}${shown.length !== gs.length ? ' sur ' + gs.length : ''}` : '';
  renderSerie();
  if (!gs.length) { $('#list').innerHTML = `<div class="empty"><h2>Ta collection est vide</h2><p>Scanne tes livres à la suite (scannette ou bouton « Scanner »), puis clique sur « Tout ajouter ».</p></div>`; return; }
  const dups = duplicatePairs();
  $('#dups').hidden = !dups.length || !!currentSlug();
  $('#dups-list').innerHTML = dups.map(d => `<div class="lrow" style="grid-template-columns:minmax(0,1fr) auto"><div><div class="t">« ${esc(d.small.serie)} » ressemble à « ${esc(d.big.serie)} »</div><div class="s">${d.small.items.length} livre${d.small.items.length > 1 ? 's' : ''} à déplacer dans « ${esc(d.big.serie)} » (${d.big.items.length} livre${d.big.items.length > 1 ? 's' : ''})</div></div>
    <div class="lbtn"><button class="btn main" type="button" data-merge="${esc(d.small.key)}" data-into="${esc(d.big.key)}">Fusionner</button><button class="btn ghost" type="button" data-ign="${esc(d.key)}">Ce sont 2 séries</button></div></div>`).join('');
  if (!shown.length) { $('#list').innerHTML = `<div class="empty"><p>Aucune série de ta collection ne correspond à « ${esc(S.search)} ».${$('#results').hidden ? ' Appuie sur Entrée pour chercher dans les bases de livres.' : ''}</p></div>`; return; }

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
    // type et « Suivie » en texte discret (plus d'étiquette posée sur la couverture)
    const typeT = V('L_type') ? `<span class="typ">${esc(g.type)}</span>` : '';
    const suivT = !g.items.length ? 'Suivie, aucun tome possédé' : '';
    return `<article class="serie"><a class="head" href="#serie-${esc(g.slug)}">
      ${V('L_cover') ? `<span class="cvw-l">${coverHtml(itemCover(first, g), g.serie.slice(0, 2), 'cv mini')}</span>` : ''}
      <div><h3>${esc(g.serie)}</h3>
      ${V('L_who') || typeT ? `<p class="who">${typeT}${typeT && V('L_who') ? ' · ' : ''}${V('L_who') ? esc([g.auteur, g.editeur].filter(Boolean).join(' · ') || 'Auteur et éditeur à compléter') : ''}</p>` : ''}
      ${(V('L_count') || V('L_read')) && tot ? `<div class="pbar" role="img" aria-label="${nb} tomes sur ${tot}, ${g.readT} lus"><i class="r" style="width:${pRead}%"></i><i style="width:${pOwn}%"></i></div>` : ''}
      ${stats || suivT ? `<p class="sc-m">${[suivT, stats].filter(Boolean).join(' · ')}</p>` : ''}
      ${V('L_missing') && g.missing.length ? `<p class="miss">Manque : ${(r => r.slice(0, 4).map(rangeLabel).join(', ') + (r.length > 4 ? '…' : ''))(ranges(g.missing))}</p>` : ''}
      ${V('L_next') && g.upcoming?.length ? `<p class="soonl">À paraître : T${esc(g.upcoming[0].t)} · ${esc(fmtSortie(g.upcoming[0].sortie))}${g.upcoming.length > 1 ? ` (+${g.upcoming.length - 1})` : ''}</p>` : ''}</div>
    </a></article>`;
  }).join('');
}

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
export function visibleGroups(gs = groups()) {
  const sig = [S.search, S.filterType, !!S.view.unread, S.view.sort || 'az'].join('§');
  if (visCache && visCache.gs === gs && visCache.sig === sig) return visCache.out.slice();
  const q = norm(S.search), qws = q.split(' ').filter(w => w && !STOP.has(w));
  const fz = h => qws.length ? qws.reduce((sum, w) => sum + wordScore(w, h.w), 0) / qws.length : 0;
  const hit = h => h.n.includes(q) || fz(h) >= 0.75;
  const list = gs.filter(g => (S.filterType === 'Tous' || g.type === S.filterType) && (!S.view.unread || g.unread > 0) &&
    (!q || (h => hit(h.main) || h.its.some(hit))(groupHay(g))));
  const cmp = SORTS[S.view.sort] || SORTS.az;
  const out = list.sort((a, b) => cmp(a, b) || SORTS.az(a, b));
  visCache = { gs, sig, out };
  return out.slice();
}
$('#sort').addEventListener('change', () => { S.view = { ...S.view, sort: $('#sort').value }; saveView(); });
$('#only-unread').addEventListener('click', () => { S.view = { ...S.view, unread: !S.view.unread }; saveView(); });

/* ================= livres prêtés ================= */
function renderLoans() {
  const loans = S.items.filter(i => i.prete && !i.retire).sort((a, b) => (a.pretLe || '').localeCompare(b.pretLe || ''));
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
