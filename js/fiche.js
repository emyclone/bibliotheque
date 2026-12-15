// Fiche d’un livre (formulaire)
import {
  doc, setDoc
} from '../firebase.js';
import { S } from './etat.js';
import { $, esc, frDate, isSpecial, norm, pubKey, RETRAITS, store, toast } from './outils.js';
import { findGroup, itemsRef, types } from './donnees.js';
import { coverHtml, eanCovers } from './couvertures.js';
import { render, renderTypes } from './liste.js';
import { lookupEAN } from './bases.js';
import { cleanItem, renderLot, saveLot } from './scan.js';
import { resolveSerie } from './editions.js';
import { tombItem } from './synchro.js';

/* ================= fiche livre ================= */
const F = ['serie', 'tome', 'version', 'titre', 'auteur', 'editeur', 'type', 'prix', 'ean', 'notes', 'couv'];
function showFormCover() { const c = $('#f-couv').value, e = $('#f-ean').value.replace(/\D/g, ''); $('#f-cv').innerHTML = coverHtml(/^data:/.test(c) ? [c, ...eanCovers(e)] : [...eanCovers(e), c], 'Aucune'); $('#f-cv-del').hidden = !$('#f-couv').value; }
$('#f-cv-btn').addEventListener('click', () => $('#f-cv-file').click());
$('#f-cv-file').addEventListener('change', async () => {
  const f = $('#f-cv-file').files[0]; $('#f-cv-file').value = ''; if (!f) return;
  try {
    const bmp = await createImageBitmap(f);
    const sc = Math.min(1, 320 / bmp.width), c = document.createElement('canvas');
    c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    $('#f-couv').value = c.toDataURL('image/jpeg', 0.75); showFormCover();
  } catch { $('#f-note').textContent = 'Impossible de lire cette photo.'; }
});
$('#f-cv-del').addEventListener('click', () => { $('#f-couv').value = ''; showFormCover(); });
$('#f-ean').addEventListener('change', showFormCover);
$('#f-ean-go').addEventListener('click', async () => {
  const ean = $('#f-ean').value.replace(/\D/g, '');
  if (!/^\d{8,13}$/.test(ean)) { $('#f-note').textContent = 'Saisis d’abord un code EAN valide (13 chiffres, sous le code-barres).'; return; }
  const b = $('#f-ean-go'); b.disabled = true; b.textContent = 'Recherche…';
  try {
    const r = await lookupEAN(ean);
    if (!r) { $('#f-note').textContent = 'Aucune fiche trouvée pour ce code. Complète à la main.'; return; }
    for (const k of ['serie', 'tome', 'titre', 'auteur', 'editeur', 'prix']) if (r[k] !== null && r[k] !== undefined && r[k] !== '') $('#f-' + k).value = k === 'prix' ? String(r.prix).replace('.', ',') : r[k];
    if (r.version) $('#f-version').value = r.version;
    if (!/^data:/.test($('#f-couv').value)) $('#f-couv').value = r.couv || '';
    showFormCover();
    $('#f-note').textContent = 'Fiche remplie à partir du code ' + ean + ' (' + r.src + ') : vérifie avant d’enregistrer.';
  } catch { $('#f-note').textContent = 'Recherche impossible (réseau ?).'; }
  finally { b.disabled = false; b.textContent = 'Remplir depuis ce code'; }
});
export function openForm(o = {}, ctx = { mode: 'new' }, note = '') {
  S.form = { mode: ctx.mode, id: ctx.id || null, lid: ctx.lid || null };
  renderTypes();
  for (const k of F) $('#f-' + k).value = (k === 'prix' && typeof o.prix === 'number') ? String(o.prix).replace('.', ',') : (o[k] ?? '');
  if (!o.type) $('#f-type').value = store.get('last-type', types()[0]);
  if (o.type && ![...$('#f-type').options].some(op => op.value === o.type)) { $('#f-type').insertAdjacentHTML('beforeend', `<option>${esc(o.type)}</option>`); $('#f-type').value = o.type; }
  $('#f-lu').checked = !!o.lu; $('#f-prete').checked = !!o.prete; $('#f-pretA').value = o.pretA || '';
  $('#f-retire').innerHTML = `<option value="">Non, je l'ai</option>` + [...new Set([...RETRAITS, o.retire].filter(Boolean))].map(r => `<option ${r === o.retire ? 'selected' : ''}>${esc(r)}</option>`).join('');
  $('#f-pret-l').hidden = !o.prete;
  $('#f-suivi-info').textContent = [o.prete && o.pretLe ? `Prêté le ${frDate(o.pretLe)}${o.pretA ? ' à ' + o.pretA : ''}.` : '', o.retire && o.retireLe ? `Retiré le ${frDate(o.retireLe)} (${o.retire}).` : ''].filter(Boolean).join(' ');
  showFormCover();
  $('#f-h').textContent = { new: 'Nouveau livre', edit: 'Modifier ce livre', lot: 'Livre scanné' }[S.form.mode];
  $('#f-save').textContent = S.form.mode === 'lot' ? 'Ajouter à la collection' : 'Enregistrer';
  $('#f-note').textContent = note;
  const del = $('#f-del'); del.hidden = S.form.mode === 'new'; del.textContent = S.form.mode === 'lot' ? 'Retirer de la liste' : 'Supprimer'; del.classList.remove('armed');
  // fiche précédente / suivante dans la série
  const cur = S.form.mode === 'edit' ? S.items.find(i => i.id === S.form.id) : null;
  const sib = cur ? siblings(cur) : [], idx = cur ? sib.findIndex(x => x.id === cur.id) : -1;
  $('#f-nav').hidden = !cur || sib.length < 2;
  $('#f-prev').disabled = idx <= 0; $('#f-next').disabled = idx < 0 || idx >= sib.length - 1;
  $('#f-pos').textContent = cur ? `${idx + 1} / ${sib.length}` : '';
  $('#f-addver').hidden = S.form.mode !== 'edit';
  S.form.sig = formSig();
  if (!$('#dlg').open) $('#dlg').showModal();
  setTimeout(() => $(S.form.mode === 'edit' ? '#f-version' : (o.serie ? '#f-tome' : '#f-serie')).focus(), 30);
}
function seriesAutofill() {
  const g = findGroup($('#f-serie').value); if (!g) return;
  if (norm(g.serie) !== norm($('#f-serie').value)) { $('#f-note').textContent = `Nom rapproché de la série existante « ${g.serie} » (« ${$('#f-serie').value} » tapé). Si ce n’est pas la même série, corrige le nom.`; $('#f-serie').value = g.serie; }
  if ($('#f-prix').value === '' && g.prix) $('#f-prix').value = String(g.prix).replace('.', ',');
  if (!$('#f-auteur').value) $('#f-auteur').value = g.auteur || '';
  if (!$('#f-editeur').value) $('#f-editeur').value = g.editeur || '';
  if (g.type) $('#f-type').value = g.type;
  if (S.form.mode === 'new' && $('#f-tome').value === '') $('#f-tome').value = g.next;
}
$('#f-serie').addEventListener('change', seriesAutofill);
$('#f-prete').addEventListener('change', () => { $('#f-pret-l').hidden = !$('#f-prete').checked; if ($('#f-prete').checked) $('#f-pretA').focus(); });
$('#f-cancel').addEventListener('click', () => $('#dlg').close());
function formSig() { return JSON.stringify([...F.map(k => $('#f-' + k).value), $('#f-lu').checked, $('#f-prete').checked, $('#f-pretA').value, $('#f-retire').value]); }
// enregistre la fiche ouverte ; renvoie le livre enregistré, ou null si la fiche est incomplète
function saveForm() {
  const raw = {}; for (const k of F) raw[k] = $('#f-' + k).value;
  const prevIt = S.form.mode === 'edit' ? (S.items.find(i => i.id === S.form.id) || {}) : {};
  raw.lu = $('#f-lu').checked; raw.prete = $('#f-prete').checked; raw.pretA = $('#f-pretA').value; raw.retire = $('#f-retire').value;
  raw.pretLe = prevIt.prete ? prevIt.pretLe : ''; raw.retireLe = prevIt.retire === raw.retire ? prevIt.retireLe : '';
  const o = cleanItem(raw);
  if (!o.serie) { $('#f-serie').focus(); return null; }
  store.set('last-type', o.type);
  {
    if (S.form.mode === 'edit') {
      const old = S.items.find(i => i.id === S.form.id) || {};
      setDoc(doc(itemsRef(), S.form.id), { ...o, ajout: old.ajout || Date.now(), par: old.par || S.me.email, maj: Date.now() }).catch(err => toast('Erreur d’enregistrement (' + err.code + ').'));
    } else {
      setDoc(doc(itemsRef()), { ...o, ajout: Date.now(), maj: Date.now(), par: S.me.email }).catch(err => toast('Erreur d’enregistrement (' + err.code + ').'));
      if (S.form.mode === 'lot') { S.lot = S.lot.filter(l => l.lid !== S.form.lid); saveLot(); renderLot(); }
    }
  }
  return o;
}
const savedMsg = o => `Enregistré : ${o.serie}${o.tome !== null ? ' — T' + o.tome : ''} · ${o.version}`;
// même nom de série chez un autre éditeur : on demande avant d'enregistrer (nouvelle fiche, ou série/éditeur changés)
async function checkEdition() {
  const serie = $('#f-serie').value.trim(), editeur = $('#f-editeur').value.trim();
  if (S.form.mode === 'edit') { const old = S.items.find(i => i.id === S.form.id) || {}; if (norm(old.serie) === norm(serie) && pubKey(old.editeur) === pubKey(editeur)) return true; }
  const s = await resolveSerie(serie, editeur);
  if (s === null) return false;
  $('#f-serie').value = s; return true;
}
$('#form').addEventListener('submit', async e => {
  e.preventDefault();
  if (!(await checkEdition())) return;
  const o = saveForm(); if (!o) return;
  $('#dlg').close(); toast(savedMsg(o));
  $('#q').value = ''; S.search = ''; render();
});
// les fiches de la même série, dans l'ordre des tomes
function siblings(it) {
  return S.items.filter(i => norm(i.serie) === norm(it.serie)).sort((a, b) => (a.tome ?? 1e9) - (b.tome ?? 1e9) || (isSpecial(a.version) ? 1 : 0) - (isSpecial(b.version) ? 1 : 0) || String(a.version).localeCompare(String(b.version)) || (a.retire ? 1 : 0) - (b.retire ? 1 : 0));
}
async function formNav(dir) {
  if (S.form.mode !== 'edit') return;
  const cur = S.items.find(i => i.id === S.form.id); if (!cur) return;
  const sib = siblings(cur), i = sib.findIndex(x => x.id === cur.id), next = sib[i + dir];
  if (!next) return;
  let msg = '';
  if (formSig() !== S.form.sig) { if (!(await checkEdition())) return; const o = saveForm(); if (!o) return; msg = savedMsg(o) + '. '; }
  openForm(next, { mode: 'edit', id: next.id }, msg ? msg.trim() : '');
}
$('#f-prev').addEventListener('click', () => formNav(-1));
$('#f-addver').addEventListener('click', async () => {
  const cur = S.items.find(i => i.id === S.form.id); if (!cur) return;
  if (formSig() !== S.form.sig && (!(await checkEdition()) || !saveForm())) return;
  const g = findGroup(cur.serie);
  const c = (g?.cat?.tomes || []).find(x => x.t === cur.tome);
  openForm({ serie: cur.serie, tome: cur.tome, auteur: cur.auteur, editeur: cur.editeur, type: cur.type, titre: cur.titre, version: '' }, { mode: 'new' },
    `Nouvelle version du T${cur.tome ?? '—'} : choisis-la (Collector, Relié…), puis renseigne son prix et son code EAN.` + (c?.autres?.length ? ' Connues : ' + c.autres.join(', ') + '.' : ''));
  setTimeout(() => $('#f-version').focus(), 40);
});
$('#f-next').addEventListener('click', () => formNav(1));
let delArm = null;
$('#f-del').addEventListener('click', async () => {
  const b = $('#f-del');
  if (S.form.mode === 'lot') { S.lot = S.lot.filter(l => l.lid !== S.form.lid); saveLot(); renderLot(); $('#dlg').close(); return; }
  if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = 'Confirmer la suppression'; clearTimeout(delArm); delArm = setTimeout(() => { b.classList.remove('armed'); b.textContent = 'Supprimer'; }, 4000); return; }
  // marque de suppression plutôt qu'effacement : les autres appareils l'apprennent à leur prochaine synchro
  setDoc(doc(itemsRef(), S.form.id), tombItem()).catch(err => toast('Suppression impossible (' + err.code + ').'));
  $('#dlg').close(); toast('Livre supprimé de la collection.');
});
