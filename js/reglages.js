// Réglages, sauvegarde et import, appli installable
import {
  arrayRemove, arrayUnion, collection, doc, onSnapshot, setDoc, updateDoc, writeBatch
} from '../firebase.js';
import { S } from './etat.js';
import { VERSION, $, DEFAULT_TYPES, esc, norm, store } from './outils.js';
import { fs, itemsRef, selectCollection, types, V, versions, VIEW_OPTS } from './donnees.js';
import { render } from './liste.js';
import { applyTheme, renderIconSettings } from './apparence.js';
import { cleanItem } from './scan.js';

/* ================= réglages ================= */
export function renderSettings() {
  if (!S.col) return;
  renderIconSettings();
  $('#st-name').value = S.col.nom || '';
  // seule la personne qui a créé la collection peut ajouter ou retirer des personnes (règle Firebase)
  const isOwner = S.col.owner === S.me.uid;
  $('#st-members').innerHTML = (S.col.members || []).map(m => `<span class="pill">${esc(m)}${m === S.me.email.toLowerCase() ? ' (toi)' : isOwner ? `<button type="button" data-unmail="${esc(m)}" aria-label="Retirer ${esc(m)}">×</button>` : ''}</span>`).join('');
  $('#st-mail-line').hidden = !isOwner;
  $('#st-mem-hint').textContent = isOwner ? 'Chaque personne se connecte avec son compte Google. Ajoute son adresse Gmail exacte.' : 'Seule la personne qui a créé cette collection peut ajouter ou retirer des personnes.';
  $('#st-versions').innerHTML = versions().map(v => `<span class="pill">${esc(v)}<button type="button" data-unver="${esc(v)}" aria-label="Retirer la version ${esc(v)}">×</button></span>`).join('');
  $('#st-types').innerHTML = types().map(t => `<span class="pill">${esc(t)}<button type="button" data-untype="${esc(t)}" aria-label="Retirer le type ${esc(t)}">×</button></span>`).join('');
  $('#st-switch').innerHTML = S.cols.map(c => `<option value="${esc(c.id)}" ${c.id === S.col.id ? 'selected' : ''}>${esc(c.nom || 'Sans nom')}</option>`).join('');
}
export const colRef = () => doc(fs, 'collections', S.col.id);
export const stNote = t => { $('#st-note').textContent = t; };
function showTab(name) {
  for (const b of document.querySelectorAll('#settings .tab')) b.setAttribute('aria-selected', String(b.dataset.tab === name));
  for (const p of document.querySelectorAll('#settings .tabp')) p.hidden = p.dataset.p !== name;
  store.set('st-tab', name); stNote('');
}
document.querySelector('#settings .tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) showTab(b.dataset.tab); });
export function renderView() {
  if (!$('#st-view')) return;
  const sz = S.view.cvsize || 'm', th = S.view.theme || 'auto';
  $('#st-view').innerHTML = `<div class="sec"><h3>Thème</h3><div class="seg" role="radiogroup" aria-label="Thème">${[['light', 'Clair'], ['dark', 'Sombre'], ['auto', 'Automatique']].map(([k, l]) => `<label class="segi"><input type="radio" name="theme" value="${k}" ${k === th ? 'checked' : ''}> ${l}</label>`).join('')}</div><p class="hintline" style="margin-top:6px">Automatique suit le réglage de ton ordinateur ou de ton téléphone.</p></div><div class="sec"><h3>Taille des couvertures</h3><div class="seg" role="radiogroup" aria-label="Taille des couvertures">${[['s', 'Petites'], ['m', 'Moyennes'], ['l', 'Grandes']].map(([k, l]) => `<label class="segi"><input type="radio" name="cvsz" value="${k}" ${k === sz ? 'checked' : ''}> ${l}</label>`).join('')}</div></div>` + VIEW_OPTS.map(([title, opts]) => `<div class="sec"><h3>${esc(title)}</h3><div class="optgrid">${opts.map(([k, l]) => `<label class="ck"><input type="checkbox" data-view="${k}" ${V(k) ? 'checked' : ''}> ${esc(l)}</label>`).join('')}</div></div>`).join('');
}
let viewT = null;
export function saveView() {
  store.set('view-' + S.me.uid + '-' + S.col.id, S.view);
  render();
  clearTimeout(viewT);
  viewT = setTimeout(() => setDoc(doc(fs, 'collections', S.col.id, 'prefs', S.me.uid), { view: S.view, maj: Date.now() }).catch(() => stNote('Réglage gardé sur cet appareil seulement (enregistrement en ligne impossible).')), 600);
}
$('#st-view').addEventListener('change', e => { if (e.target.name === 'theme') { S.view = { ...S.view, theme: e.target.value }; applyTheme(S.view.theme); saveView(); return; } if (e.target.name === 'cvsz') { S.view = { ...S.view, cvsize: e.target.value }; saveView(); return; } const c = e.target.closest('[data-view]'); if (!c) return; S.view = { ...S.view, [c.dataset.view]: c.checked }; saveView(); });
$('#st-view-reset').addEventListener('click', () => { S.view = {}; renderView(); saveView(); stNote('Toutes les informations sont de nouveau affichées.'); });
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
  const t = b.dataset.untype, n = S.items.filter(i => i.type === t).length;
  updateDoc(colRef(), { types: types().filter(x => x !== t) }).then(() => stNote(n ? `Type « ${t} » retiré de la liste. ${n} livre(s) le gardent : il reste visible dans les filtres tant qu’ils l’utilisent.` : `Type « ${t} » retiré.`)).catch(er => stNote('Erreur : ' + er.code));
});
$('#st-switch').addEventListener('change', () => { const c = S.cols.find(x => x.id === $('#st-switch').value); if (c) { selectCollection(c); stNote('Collection affichée : ' + c.nom); } });
$('#st-new-col').addEventListener('click', async () => {
  // l'identifiant est connu avant l'écriture : l'appli bascule sur la nouvelle collection dès qu'elle apparaît
  // (avant, la collection courante était remise à « aucune » après coup, et l'import ou l'ajout plantaient)
  try { const ref = doc(collection(fs, 'collections')); store.set('col-' + S.me.uid, ref.id); await setDoc(ref, { nom: 'Nouvelle collection', owner: S.me.uid, members: [S.me.email.toLowerCase()], types: DEFAULT_TYPES, cree: Date.now() }); stNote('Collection créée : renomme-la ci-dessus.'); }
  catch (e) { stNote('Erreur : ' + e.code); }
});
// export CSV
const COLS = ['serie', 'tome', 'version', 'titre', 'auteur', 'editeur', 'type', 'prix', 'ean', 'notes', 'lu', 'prete', 'pretA', 'pretLe', 'retire', 'retireLe'];
$('#st-export').addEventListener('click', () => {
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  // + date d'ajout (sinon « Derniers ajouts » et le tri « Récents » seraient faussés après une restauration)
  const iso = t => t ? new Date(t).toISOString() : '';
  const csv = '﻿' + [[...COLS, 'ajout'].join(';'), ...S.items.map(i => [...COLS.map(c => q(c === 'prix' && typeof i.prix === 'number' ? String(i.prix).replace('.', ',') : (c === 'ean' && i.ean ? '\t' + i.ean : (c === 'lu' || c === 'prete') ? (i[c] ? 'oui' : '') : i[c]))), q(iso(i.ajout))].join(';'))].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const d = new Date(); a.download = `bibliotheque-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.csv`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  stNote(`Sauvegarde téléchargée (${S.items.length} livres).`);
  // date du dernier export, partagée avec la collection (sert au rappel sur l'accueil)
  setDoc(doc(fs, 'collections', S.col.id, 'meta', 'sauvegarde'), { derniere: Date.now(), par: S.me.email, livres: S.items.length }).catch(() => {});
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
  // date d'ajout d'origine si le fichier en contient une (sauvegardes faites depuis le 15/12/2026), sinon maintenant
  const list = rows.slice(1).map(r => { const o = {}; for (const k of COLS) if (idx(k) >= 0) o[k] = (r[idx(k)] || '').trim(); const t = idx('ajout') >= 0 ? Date.parse((r[idx('ajout')] || '').trim()) : NaN; return { ...cleanItem(o), ajout: isFinite(t) ? t : Date.now() }; }).filter(o => o.serie);
  try {
    for (let i = 0; i < list.length; i += 400) { const b = writeBatch(fs); for (const o of list.slice(i, i + 400)) b.set(doc(itemsRef()), { ...o, maj: Date.now(), par: S.me.email }); await b.commit(); }
    stNote(`${list.length} livres importés.`); $('#imp-txt').value = ''; $('#imp').hidden = true;
  } catch (e) { stNote('Import interrompu : ' + (e.code || e.message || e)); }
});

/* ================= appli installable ================= */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
$('#st-version').textContent = 'Version de l’appli : ' + VERSION;
// clé Google Books : collections/{id}/meta/cles, lue à l'ouverture de la collection
let unsubKeys = null, unsubSave = null;
export function watchKeys(id) {
  // date du dernier export CSV : collections/{id}/meta/sauvegarde
  unsubSave && unsubSave(); S.lastExport = null;
  unsubSave = onSnapshot(doc(fs, 'collections', id, 'meta', 'sauvegarde'), snap => { S.lastExport = snap.exists() ? snap.data().derniere || null : null; renderSaveReminder(); }, () => {});
  unsubKeys && unsubKeys(); S.gkey = '';
  unsubKeys = onSnapshot(doc(fs, 'collections', id, 'meta', 'cles'), snap => { S.gkey = (snap.exists() && snap.data().googleBooks) || ''; if (!$('#st-gkey').matches(':focus')) $('#st-gkey').value = S.gkey; }, () => {});
}
$('#st-gkey-save').addEventListener('click', () => {
  const v = $('#st-gkey').value.trim();
  if (v && !/^[A-Za-z0-9_-]{30,60}$/.test(v)) { stNote('Cette clé ne ressemble pas à une clé Google (elle commence en général par « AIza »).'); return; }
  setDoc(doc(fs, 'collections', S.col.id, 'meta', 'cles'), { googleBooks: v }).then(() => stNote(v ? 'Clé Google Books enregistrée.' : 'Clé Google Books retirée.')).catch(e => stNote('Erreur : ' + e.code));
});
// rappel de sauvegarde sur l'accueil : jamais faite (dès 20 livres) ou plus d'un mois ; « Plus tard » = une semaine de répit
export function renderSaveReminder() {
  const el = $('#hp-save'); if (!el || !S.col) return;
  const n = S.items.filter(i => !i.retire).length, last = S.lastExport, days = last ? Math.floor((Date.now() - last) / 864e5) : null;
  const later = store.get('save-later-' + S.col.id, 0) > Date.now();
  const due = n >= 20 && (last === null || days > 30) && !later;
  el.hidden = !due;
  if (due) $('#hp-save-t').textContent = last === null ? `Tu n'as encore jamais téléchargé de sauvegarde de tes ${n} livres. Une copie sur ton ordinateur te protège en cas de problème.` : `Ta dernière sauvegarde date d'il y a ${days} jours. Pense à en télécharger une nouvelle.`;
}
$('#hp-save-go').addEventListener('click', () => { $('#st-export').click(); $('#hp-save').hidden = true; });
$('#hp-save-later').addEventListener('click', () => { store.set('save-later-' + S.col.id, Date.now() + 7 * 864e5); $('#hp-save').hidden = true; });
// état de la dernière synchronisation (pour vérifier que l'appli ne relit pas toute la collection à chaque ouverture)
function renderSync() {
  const f = (i, quoi) => i?.mode ? `${quoi} : synchro ${i.mode}, ${i.recus} fiche${i.recus > 1 ? 's' : ''} reçue${i.recus > 1 ? 's' : ''} du serveur` : '';
  $('#st-sync').textContent = [f(S.sync.items, 'Livres'), f(S.sync.cats, 'Listes de tomes')].filter(Boolean).join(' · ') + (S.sync.items?.mode ? ' (depuis l’ouverture de l’appli).' : '');
}
$('#set-btn').addEventListener('click', () => setTimeout(renderSync, 0));
