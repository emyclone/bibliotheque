// Livres scannés en attente (lot), litiges, caméra
import {
  doc, setDoc, writeBatch
} from '../firebase.js';
import { S } from './etat.js';
import { $, esc, euro, norm, num, store, toast, today } from './outils.js';
import { findGroup, fs, itemsRef, types } from './donnees.js';
import { lookupEAN } from './bases.js';
import { openForm } from './fiche.js';
import { resolveSerie } from './editions.js';

/* ================= lot de livres scannés ================= */
export const saveLot = () => { if (S.col) store.set('lot-' + S.col.id, S.lot); };
export function inCollection(ean) { return S.items.filter(i => !i.retire && String(i.ean || '') === ean); }
export function addToLot(ean) {
  if (S.lot.some(e => e.ean === ean)) { toast('Déjà dans la liste des livres scannés.'); return false; }
  const e = { lid: Math.random().toString(36).slice(2), ean, status: 'recherche', sel: true, data: { ean } };
  const dup = inCollection(ean);
  if (dup.length) { e.status = 'doublon'; e.sel = false; e.data = { ...dup[0] }; delete e.data.id; }
  S.lot.unshift(e); saveLot(); renderLot();
  if (e.status === 'recherche') lookupLot(e);
  return e;
}
export async function lookupLot(e) {
  let r = null, net = false;
  try { r = await lookupEAN(e.ean); } catch { net = true; }
  const cur = S.lot.find(x => x.lid === e.lid); if (!cur) return;
  // réseau en panne : on le dit, et on réessaiera (retour du réseau, prochain lancement, ou dans 30 s)
  if (net || !navigator.onLine) { cur.status = 'reseau'; cur.sel = false; saveLot(); renderLot(); scheduleRetry(); return; }
  if (r) { cur.data = { version: 'Normale', ...r, version: r.version || 'Normale' }; cur.status = 'ok'; }
  else { cur.status = 'inconnu'; cur.sel = false; }
  if (checkConflict(cur)) toast(`Litige : tu as déjà ${lotLabel(cur)} avec un autre code. Choisis quoi faire dans « Livres scannés ».`);
  saveLot(); renderLot();
}
// nouvel essai des scans bloqués par le réseau
let retryT = null;
function retryNetwork() { clearTimeout(retryT); retryT = null; for (const e of S.lot.filter(x => x.status === 'reseau')) { e.status = 'recherche'; lookupLot(e); } renderLot(); }
function scheduleRetry() { if (!retryT) retryT = setTimeout(retryNetwork, 30000); }
window.addEventListener('online', retryNetwork);
// Litige : même série, même tome, même version… mais un autre code EAN
function conflictFor(e) {
  const d = e.data || {};
  if (e.keep || !d.serie || typeof d.tome !== 'number') return null;
  const g = findGroup(d.serie); if (!g) return null;
  return (g.tomes.get(d.tome) || []).find(it => norm(it.version || 'Normale') === norm(d.version || 'Normale') && String(it.ean || '') !== String(d.ean || '')) || null;
}
function checkConflict(e) {
  if (e.status !== 'ok' && e.status !== 'conflit') return false;
  const c = conflictFor(e);
  if (c) { const was = e.status; e.status = 'conflit'; e.sel = false; e.conflictId = c.id; return was !== 'conflit'; }
  if (e.status === 'conflit') { e.status = 'ok'; e.sel = true; delete e.conflictId; }
  return false;
}
export function refreshDuplicates() {
  let ch = false;
  for (const e of S.lot) {
    if (e.status !== 'doublon' && inCollection(e.ean).length && !e.saved) { e.status = 'doublon'; e.sel = false; ch = true; continue; }
    const before = e.status + (e.conflictId || '');
    checkConflict(e);
    if (before !== e.status + (e.conflictId || '')) ch = true;
  }
  if (ch) { saveLot(); renderLot(); }
}
export function lotLabel(e) {
  const d = e.data || {};
  if (!d.serie) return e.status === 'recherche' ? 'Recherche en cours…' : e.status === 'reseau' ? 'Problème de réseau — nouvel essai automatique' : 'Livre non trouvé — clique pour compléter';
  return `${d.serie}${typeof d.tome === 'number' ? ' — T' + d.tome : ''}`;
}
export function renderLot() {
  $('#lot').hidden = !S.lot.length;
  if (!S.lot.length) return;
  const ready = S.lot.filter(e => e.sel && e.data?.serie && e.status !== 'recherche' && e.status !== 'conflit').length;
  $('#lot-h').textContent = `Livres scannés (${S.lot.length})`;
  $('#lot-save').textContent = ready ? `Tout ajouter (${ready})` : 'Tout ajouter';
  $('#lot-save').disabled = !ready;
  const TAG = { recherche: ['wait', 'Recherche'], reseau: ['wait', 'Réseau'], ok: ['ok', 'Trouvé'], inconnu: ['no', 'À compléter'], doublon: ['dup', 'Déjà possédé'], conflit: ['no', 'Litige'] };
  $('#lot-list').innerHTML = S.lot.map(e => {
    const d = e.data || {}, [cls, txt] = TAG[e.status] || TAG.inconnu;
    // type affiché, avec « à vérifier » quand l'appli n'a rien trouvé de sûr
    const sub = [d.type ? d.type + (d.typeGuess ? ' (type à vérifier)' : '') : '', d.version && d.version !== 'Normale' ? d.version : '', euro(d.prix), d.editeur, e.ean].filter(Boolean).join(' · ');
    if (e.status === 'conflit') {
      const old = S.items.find(i => i.id === e.conflictId) || {};
      const oldTxt = [old.version || 'Normale', old.ean ? 'code ' + old.ean : 'sans code', euro(old.prix), old.ajout ? 'ajouté le ' + new Date(old.ajout).toLocaleDateString('fr-FR') : ''].filter(Boolean).join(' · ');
      return `<div class="lrow conflict"><span class="warn" aria-hidden="true">!</span>
        <div><div class="t"><span class="tag ${cls}">${txt}</span>${esc(lotLabel(e))}</div>
        <div class="s"><b>Scanné :</b> ${esc(sub)}</div><div class="s"><b>Déjà dans ta collection :</b> ${esc(oldTxt)}</div>
        <div class="s">${old.ean ? 'Les deux codes sont différents : ce n’est pas la même édition.' : 'Le tome de ta collection n’a pas de code.'}</div></div>
        <div class="lbtn" style="flex-wrap:wrap"><button class="btn main" type="button" data-lrep="${e.lid}" title="Le tome de ta collection avait de mauvaises infos">${old.ean ? 'Remplacer l’ancienne fiche' : 'Compléter l’ancienne fiche'}</button><button class="btn ghost" type="button" data-lkeep="${e.lid}" title="Tu as vraiment 2 exemplaires ou 2 éditions">Garder les deux</button><button class="btn ghost" type="button" data-ledit="${e.lid}">Autre version…</button><button class="btn ghost" type="button" data-ldel="${e.lid}" aria-label="Ignorer ce scan">✕</button></div></div>`;
    }
    return `<div class="lrow"><input type="checkbox" data-sel="${e.lid}" ${e.sel ? 'checked' : ''} aria-label="Ajouter ce livre">
      <div><div class="t"><span class="tag ${cls}">${txt}</span>${esc(lotLabel(e))}</div><div class="s">${esc(sub)}${d.src ? ' · source : ' + esc(d.src) : ''}</div></div>
      <div class="lbtn"><button class="btn ghost" type="button" data-ledit="${e.lid}">Modifier</button><button class="btn ghost" type="button" data-ldel="${e.lid}" aria-label="Retirer de la liste">✕</button></div></div>`;
  }).join('');
}
$('#lot-list').addEventListener('click', e => {
  const s = e.target.closest('[data-sel]');
  if (s) { const x = S.lot.find(l => l.lid === s.dataset.sel); if (x) { x.sel = s.checked; saveLot(); renderLot(); } return; }
  const ed = e.target.closest('[data-ledit]');
  if (ed) { const x = S.lot.find(l => l.lid === ed.dataset.ledit); if (x) openForm({ ...x.data }, { mode: 'lot', lid: x.lid }, x.status === 'doublon' ? 'Tu as déjà ce livre. Si tu en as un autre exemplaire (ou une autre version), modifie la fiche puis enregistre.' : (x.data?.src ? 'Infos trouvées via ' + x.data.src + ' : vérifie-les.' : 'Livre non trouvé dans les bases : complète la fiche.')); return; }
  const dl = e.target.closest('[data-ldel]');
  if (dl) { S.lot = S.lot.filter(l => l.lid !== dl.dataset.ldel); saveLot(); renderLot(); return; }
  const rp = e.target.closest('[data-lrep]');
  if (rp) {
    const x = S.lot.find(l => l.lid === rp.dataset.lrep), old = x && S.items.find(i => i.id === x.conflictId);
    if (!x || !old) return;
    const d = x.data || {};
    // on garde ce qui t'est propre (notes, photo, date d'ajout) et on remplace l'identité du livre par celle du scan
    const fixed = cleanItem({ ...old, ean: d.ean || x.ean, prix: d.prix ?? old.prix, titre: d.titre || old.titre, auteur: old.auteur || d.auteur, editeur: old.editeur || d.editeur, couv: /^data:/.test(old.couv || '') ? old.couv : '' });
    setDoc(doc(itemsRef(), old.id), { ...fixed, ajout: old.ajout || Date.now(), par: old.par || S.me.email, maj: Date.now() }).catch(err => toast('Erreur d’enregistrement (' + err.code + ').'));
    S.lot = S.lot.filter(l => l !== x); saveLot(); renderLot();
    toast(`${lotLabel(x)} corrigé avec le code scanné (${d.ean || x.ean}).`);
    return;
  }
  const kp = e.target.closest('[data-lkeep]');
  if (kp) { const x = S.lot.find(l => l.lid === kp.dataset.lkeep); if (x) { x.keep = true; x.status = 'ok'; x.sel = true; delete x.conflictId; saveLot(); renderLot(); toast('Ce scan sera ajouté comme exemplaire supplémentaire avec « Tout ajouter ».'); } }
});
let clearArm = null;
$('#lot-clear').addEventListener('click', () => {
  const b = $('#lot-clear');
  if (!b.classList.contains('armed')) { b.classList.add('armed', 'danger'); b.textContent = 'Confirmer'; clearTimeout(clearArm); clearArm = setTimeout(() => { b.classList.remove('armed', 'danger'); b.textContent = 'Vider'; }, 4000); return; }
  b.classList.remove('armed', 'danger'); b.textContent = 'Vider';
  S.lot = []; saveLot(); renderLot();
});
export function cleanItem(d) {
  const yes = v => v === true || /^(oui|1|true|x|vrai)$/i.test(String(v ?? '').trim());
  const prete = yes(d.prete), retire = String(d.retire || '').trim();
  return {
    lu: yes(d.lu), prete, pretA: prete ? String(d.pretA || '').trim() : '', pretLe: prete ? (d.pretLe || today()) : '',
    retire, retireLe: retire ? (d.retireLe || today()) : '',
    serie: String(d.serie || '').trim(), tome: typeof d.tome === 'number' ? d.tome : num(d.tome), version: String(d.version || '').trim() || 'Normale',
    titre: String(d.titre || '').trim(), auteur: String(d.auteur || '').trim(), editeur: String(d.editeur || '').trim(), type: String(d.type || types()[0]).trim(),
    prix: typeof d.prix === 'number' ? d.prix : num(d.prix), ean: String(d.ean || '').replace(/\D/g, ''), notes: String(d.notes || '').trim(),
    couv: (c => (/^https:\/\//.test(c) && c.length < 2000) || (/^data:image\//.test(c) && c.length < 300000) ? c : '')(String(d.couv || ''))
  };
}
$('#lot-save').addEventListener('click', async () => {
  const ready = S.lot.filter(e => e.sel && e.data?.serie && e.status !== 'recherche');
  if (!ready.length) return;
  const b = $('#lot-save'); b.disabled = true;
  try {
    // séries du même nom chez un autre éditeur : une question par série
    const done = new Map();
    for (const e of ready) {
      const k = norm(e.data.serie) + '|' + norm(e.data.editeur);
      if (!done.has(k)) { const s2 = await resolveSerie(e.data.serie, e.data.editeur); if (s2 === null) return; done.set(k, s2); }
      e.data = { ...e.data, serie: done.get(k) };
    }
    for (let i = 0; i < ready.length; i += 400) {
      const batch = writeBatch(fs);
      for (const e of ready.slice(i, i + 400)) batch.set(doc(itemsRef()), { ...cleanItem(e.data), ajout: Date.now(), maj: Date.now(), par: S.me.email });
      batch.commit().catch(err => toast('Erreur d’enregistrement (' + err.code + ').'));
    }
    const ids = new Set(ready.map(e => e.lid));
    S.lot = S.lot.filter(e => !ids.has(e.lid)); saveLot(); renderLot();
    toast(`${ready.length} livre${ready.length > 1 ? 's' : ''} ajouté${ready.length > 1 ? 's' : ''} à la collection.`);
  } finally { b.disabled = false; renderLot(); }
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
export function closeCam() { clearTimeout(camLoop); if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; $('#cam').hidden = true; }
$('#cam-close').addEventListener('click', closeCam);
