// Page « À acheter » et vérification des nouveautés
import {
  doc, setDoc
} from '../firebase.js';
import { S } from './etat.js';
import { $, esc, euro, fmtSortie, rangeLabel, ranges, sortieKey, sortieParts, toast } from './outils.js';
import { fs, groups } from './donnees.js';
import { coverHtml, eanCovers } from './couvertures.js';
import { render } from './liste.js';
import { goList, PAGES } from './serie.js';
import { fetchCatalogue } from './catalogue.js';
import { openForm } from './fiche.js';
import { saveView } from './reglages.js';

/* ================= à acheter : à paraître + manquants ================= */
const MOIS_L = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export function achatsData() {
  const gs = groups().filter(g => !g.cat?.achatsMasque);
  const up = gs.flatMap(g => (g.upcoming || []).map(x => ({ g, x }))).sort((a, b) => sortieKey(a.x.sortie) - sortieKey(b.x.sortie));
  const withSuivies = S.view.achSuivies !== false;
  let miss = gs.filter(g => (g.items.length || (withSuivies && g.suivie))).map(g => {
    const upSet = new Set((g.upcoming || []).map(x => x.t));
    const catBy = new Map((g.cat?.tomes || []).map(x => [x.t, x]));
    const ts = g.missing.filter(t => !upSet.has(t));
    const cost = ts.reduce((s2, t) => s2 + (catBy.get(t)?.prix ?? g.prix ?? 0), 0);
    return { g, ts, cost, catBy };
  }).filter(m => m.ts.length);
  // filtre par type (Manga, Jeunesse…) : seulement parmi les types qui ont des manquants
  const missTypes = [...new Set(miss.map(m => m.g.type || 'Sans type'))].sort((a, b) => a.localeCompare(b, 'fr'));
  const missType = missTypes.includes(S.view.achType) ? S.view.achType : 'Tous';
  const missAll = miss;
  const so = S.view.achTri || 'nb';
  miss = missType === 'Tous' ? miss : miss.filter(m => (m.g.type || 'Sans type') === missType);
  miss.sort((a, b) => so === 'az' ? a.g.serie.localeCompare(b.g.serie, 'fr') : so === 'cout' ? b.cost - a.cost : b.ts.length - a.ts.length || a.g.serie.localeCompare(b.g.serie, 'fr'));
  return { up, miss, missAll, missTypes, missType, hidden: groups().filter(g => g.cat?.achatsMasque) };
}
export function renderAchats() {
  const { up, miss, missAll, missTypes, missType, hidden } = achatsData();
  const upCost = up.reduce((s2, { g, x }) => s2 + (x.prix ?? g.prix ?? 0), 0);
  // les chiffres du haut restent ceux de toute la collection
  const missN = missAll.reduce((n, m) => n + m.ts.length, 0), missCost = missAll.reduce((s2, m) => s2 + m.cost, 0);
  $('#ach-kpi').innerHTML = [[up.length, 'à paraître', upCost ? '≈ ' + euro(upCost) : ''], [missN, 'manquants', missCost ? '≈ ' + euro(missCost) : ''], [missAll.length, `série${missAll.length > 1 ? 's' : ''} à compléter`, '']]
    .map(([v, l, sub]) => `<div class="kpi"><b>${esc(v)}</b><span>${esc(l)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`).join('');
  const tab = S.view.achTab || 'up';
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
  $('#ach-sort').value = S.view.achTri || 'nb';
  $('#ach-suiv').checked = S.view.achSuivies !== false;
  const countOf = t => missAll.filter(m => t === 'Tous' || (m.g.type || 'Sans type') === t).reduce((n, m) => n + m.ts.length, 0);
  $('#ach-types').hidden = missTypes.length < 2;
  $('#ach-types').innerHTML = ['Tous', ...missTypes].map(t => `<button type="button" class="chip" data-achtype="${esc(t)}" aria-pressed="${t === missType}">${esc(t)} <small>${countOf(t)}</small></button>`).join('');
  const fN = miss.reduce((n, m) => n + m.ts.length, 0), fCost = miss.reduce((s2, m) => s2 + m.cost, 0);
  $('#ach-filtre').hidden = missType === 'Tous';
  $('#ach-filtre').textContent = missType === 'Tous' ? '' : `${missType} : ${fN} manquant${fN > 1 ? 's' : ''} dans ${miss.length} série${miss.length > 1 ? 's' : ''}${fCost ? ' · ≈ ' + euro(fCost) : ''}`;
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
  const { up, miss, missType } = achatsData();
  const L = [`À acheter — ${S.col?.nom || 'Ma bibliothèque'} (${new Date().toLocaleDateString('fr-FR')})`];
  if (up.length) { L.push('', 'À paraître :'); for (const { g, x } of up) L.push(`- ${fmtSortie(x.sortie)} · ${g.serie} T${x.t}${x.prix ? ' · ' + euro(x.prix) : ''}`); }
  if (miss.length) { L.push('', missType === 'Tous' ? 'Manquants :' : `Manquants (${missType} uniquement) :`); for (const { g, ts, cost } of miss) L.push(`- ${g.serie}${g.editeur ? ' (' + g.editeur + ')' : ''} : ${ranges(ts).map(rangeLabel).join(', ')}${cost ? ' ≈ ' + euro(cost) : ''}`); }
  return L.join('\n').replace(/\u202f|\u00a0/g, ' ');
}
$('#ach-tabs').addEventListener('click', e => { const b = e.target.closest('[data-at]'); if (!b) return; S.view = { ...S.view, achTab: b.dataset.at }; saveView(); });
$('#ach-types').addEventListener('click', e => { const b = e.target.closest('[data-achtype]'); if (!b) return; S.view = { ...S.view, achType: b.dataset.achtype }; saveView(); });
$('#ach-sort').addEventListener('change', () => { S.view = { ...S.view, achTri: $('#ach-sort').value }; saveView(); });
$('#ach-suiv').addEventListener('change', () => { S.view = { ...S.view, achSuivies: $('#ach-suiv').checked }; saveView(); });
$('#ach-back').addEventListener('click', () => goList());
$('#ach-copy').addEventListener('click', async () => {
  const t = achatsText();
  try { await navigator.clipboard.writeText(t); toast('Liste copiée : colle-la dans un message ou une note.'); }
  catch { $('#ach-copy-t').hidden = false; $('#ach-copy-t').value = t; $('#ach-copy-t').select(); toast('Copie automatique refusée : sélectionne le texte affiché et copie-le.'); }
});
function setMasque(sl, val) {
  const g = groups().find(x => x.slug === sl); if (!g) return;
  setDoc(doc(fs, 'collections', S.col.id, 'catalogue', sl), { ...(g.cat || { serie: g.serie, tomes: [], maj: 0 }), achatsMasque: val, modif: Date.now() }).catch(err => toast('Erreur (' + err.code + ').'));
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
export function renderCheck(msg) {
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
    const before = new Set((S.cats.get(g.slug)?.tomes || []).map(x => x.t));
    await fetchCatalogue(g);
    await new Promise(r => setTimeout(r, 400));
    const after = S.cats.get(g.slug)?.tomes || [];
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
