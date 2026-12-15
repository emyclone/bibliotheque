// Thème clair/sombre, taille des couvertures, icône de l'appli
import {
  doc, onSnapshot, setDoc, updateDoc
} from '../firebase.js';
import { S } from './etat.js';
import { $, store } from './outils.js';
import { fs } from './donnees.js';
import { colRef, renderView, saveView, stNote } from './reglages.js';

/* ================= thème ================= */
export function applyTheme(t) {
  const r = document.documentElement; r.classList.remove('t-light', 't-dark');
  if (t === 'light' || t === 'dark') r.classList.add('t-' + t);
  store.set('theme', t || 'auto');
}

/* ================= taille des couvertures ================= */
export function setCvClass(el) { el.classList.remove('cv-s', 'cv-m', 'cv-l'); el.classList.add('cv-' + (S.view.cvsize || 'm')); }
$('#cvsize').addEventListener('click', e => { const b = e.target.closest('[data-cvs]'); if (!b) return; S.view = { ...S.view, cvsize: b.dataset.cvs }; saveView(); renderView(); });

/* ================= icône de l'appli ================= */
const IC_COLORS = ['#d4213a', '#151515', '#1d4ed8', '#0f766e', '#7c3aed', '#c2410c', '#be185d', '#4d7c0f'];
const IC_DEFAULT = { mode: 'texte', texte: '本', fond: '#d4213a' };
let icKey = '';
const loadImg = src => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = src; });
async function drawIcon(cfg, size, round = false) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d');
  if (round) { const r = size * 0.18; x.beginPath(); x.moveTo(r, 0); x.arcTo(size, 0, size, size, r); x.arcTo(size, size, 0, size, r); x.arcTo(0, size, 0, 0, r); x.arcTo(0, 0, size, 0, r); x.closePath(); x.clip(); }
  if (cfg.mode === 'image' && cfg.img) {
    const im = await loadImg(cfg.img); x.drawImage(im, 0, 0, size, size);
  } else {
    x.fillStyle = cfg.fond || IC_DEFAULT.fond; x.fillRect(0, 0, size, size);
    const t = (cfg.texte || IC_DEFAULT.texte).slice(0, 2);
    try { await document.fonts.load(`400 ${size}px "Dela Gothic One"`, t); } catch {}
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `400 ${Math.round(size * ([...t].length > 1 ? 0.36 : 0.5))}px "Dela Gothic One", "Zen Kaku Gothic New", system-ui, sans-serif`;
    x.fillText(t, size / 2, size * 0.53);
  }
  return c.toDataURL('image/png');
}
function paintHanko(el, cfg) {
  if (cfg.mode === 'image' && cfg.img) { el.innerHTML = ''; const i = document.createElement('img'); i.src = cfg.img; i.alt = ''; el.appendChild(i); el.style.background = 'transparent'; }
  else { el.textContent = (cfg.texte || IC_DEFAULT.texte).slice(0, 2); el.style.background = cfg.fond || IC_DEFAULT.fond; el.classList.toggle('two', [...(cfg.texte || '')].length > 1); }
}
async function applyIcon(cfg, nom) {
  const key = JSON.stringify([cfg, nom]);
  if (key === icKey) return; icKey = key;
  const c = cfg || IC_DEFAULT;
  for (const h of document.querySelectorAll('.hanko')) paintHanko(h, c);
  if (!cfg) { $('#fav').href = 'icon-192.png'; $('#apple').href = 'icon-192.png'; $('#manifest').href = 'manifest.webmanifest'; return; }
  try {
    const [d64, d180, d192, d512] = await Promise.all([drawIcon(c, 64, true), drawIcon(c, 180), drawIcon(c, 192), drawIcon(c, 512)]);
    $('#fav').href = d64; $('#apple').href = d180;
    const base = new URL('./', location.href).href;
    const m = { name: nom || 'Ma bibliothèque', short_name: (nom || 'Bibliothèque').slice(0, 12), start_url: base, scope: base, display: 'standalone', background_color: '#151515', theme_color: '#151515', lang: 'fr',
      icons: [{ src: d192, sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: d512, sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: d512, sizes: '512x512', type: 'image/png', purpose: 'maskable' }] };
    $('#manifest').href = URL.createObjectURL(new Blob([JSON.stringify(m)], { type: 'application/manifest+json' }));
  } catch {}
}
// icône de la dernière visite, affichée dès l'ouverture (avant la connexion)
{ const last = store.get('icone', null); if (last) applyIcon(last.cfg, last.nom); }
// L'icône est rangée à part (collections/{id}/meta/icone) : une image pèse jusqu'à 150 Ko
// et ne doit pas être rechargée à chaque modification de la collection.
// Ancien emplacement (champ « icone » de la collection) : lu tant que le nouveau n'existe pas, puis recopié.
let iconMeta, unsubIcon = null;
const iconRef = id => doc(fs, 'collections', id || S.col.id, 'meta', 'icone');
const curIcon = () => iconMeta !== undefined ? iconMeta : (S.col?.icone || null);
export function refreshIcon() {
  if (!S.col) return;
  applyIcon(curIcon(), S.col.nom); store.set('icone', { cfg: curIcon(), nom: S.col.nom });
  if ($('#settings')?.open) renderIconSettings();
}
export function watchIcon(id) {
  unsubIcon && unsubIcon(); iconMeta = undefined;
  unsubIcon = onSnapshot(iconRef(id), snap => {
    if (snap.exists()) iconMeta = snap.data().cfg || null;
    else {
      iconMeta = undefined;
      if (!snap.metadata.fromCache && S.col?.id === id && S.col.icone) setDoc(iconRef(id), { cfg: S.col.icone }).then(() => updateDoc(doc(fs, 'collections', id), { icone: null })).catch(() => {});
    }
    refreshIcon();
  }, () => {});
}
export function renderIconSettings() {
  const c = curIcon() || IC_DEFAULT;
  paintHanko($('#ic-prev'), c);
  $('#ic-txt').value = c.mode === 'texte' ? (c.texte || '') : '';
  $('#ic-cols').innerHTML = IC_COLORS.map(k => `<button type="button" class="sw" data-col="${k}" style="background:${k}" aria-label="Couleur ${k}" aria-pressed="${c.mode === 'texte' && (c.fond || IC_DEFAULT.fond) === k}"></button>`).join('');
}
function saveIcon(cfg) {
  setDoc(iconRef(), { cfg }).then(() => { stNote(cfg ? 'Icône mise à jour.' : 'Icône par défaut remise.'); if (S.col.icone) updateDoc(colRef(), { icone: null }).catch(() => {}); }).catch(e => stNote('Erreur : ' + e.code));
}
$('#ic-txt').addEventListener('change', () => { const t = $('#ic-txt').value.trim(); const c = curIcon()?.mode === 'texte' ? curIcon() : IC_DEFAULT; saveIcon({ mode: 'texte', texte: t || IC_DEFAULT.texte, fond: c.fond || IC_DEFAULT.fond }); });
$('#ic-cols').addEventListener('click', e => { const b = e.target.closest('[data-col]'); if (!b) return; const c = curIcon()?.mode === 'texte' ? curIcon() : IC_DEFAULT; saveIcon({ mode: 'texte', texte: $('#ic-txt').value.trim() || c.texte || IC_DEFAULT.texte, fond: b.dataset.col }); });
$('#ic-img-btn').addEventListener('click', () => $('#ic-file').click());
$('#ic-file').addEventListener('change', async () => {
  const f = $('#ic-file').files[0]; $('#ic-file').value = ''; if (!f) return;
  try {
    const bmp = await createImageBitmap(f);
    // 384 px suffisent pour l'icône (affichée au plus en 512 px), et la limite passe de 400 à 150 Ko
    const side = Math.min(bmp.width, bmp.height), c = document.createElement('canvas'); c.width = c.height = 384;
    c.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 384, 384);
    let q = 0.85, data = c.toDataURL('image/jpeg', q);
    while (data.length > 150000 && q > 0.4) { q -= 0.15; data = c.toDataURL('image/jpeg', q); }
    saveIcon({ mode: 'image', img: data });
  } catch { stNote('Impossible de lire cette image.'); }
});
$('#ic-reset').addEventListener('click', () => saveIcon(null));
