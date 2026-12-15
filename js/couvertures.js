// Couvertures : par code EAN (Amazon, Open Library, Google), photo prise par l’utilisateur
import { esc } from './outils.js';

const olCover = ean => ean && /^97[89]\d{10}$/.test(ean) ? `https://covers.openlibrary.org/b/isbn/${ean}-M.jpg?default=false` : '';
function isbn10(ean) {
  if (!/^978\d{10}$/.test(ean || '')) return '';
  const core = ean.slice(3, 12); let sum = 0;
  for (let i = 0; i < 9; i++) sum += (10 - i) * +core[i];
  const c = (11 - (sum % 11)) % 11;
  return core + (c === 10 ? 'X' : c);
}
// toutes les couvertures possibles pour CE code EAN précis (la plus fiable d'abord)
export function eanCovers(ean) {
  if (!/^97[89]\d{10}$/.test(ean || '')) return [];
  const i10 = isbn10(ean);
  return [i10 ? `https://images-na.ssl-images-amazon.com/images/P/${i10}.01.LZZZZZZZ.jpg` : '', olCover(ean), `https://books.google.com/books/content?vid=ISBN${ean}&printsec=frontcover&img=1&zoom=1`];
}
// image de couverture avec solutions de repli successives
export function coverHtml(srcs, label, cls = 'cv') {
  const list = [...new Set(srcs.filter(x => x && (/^https:\/\//.test(x) || /^data:image\//.test(x))))];
  if (!list.length) return `<div class="${cls} none" data-t="${esc(label)}"></div>`;
  return `<div class="${cls}" data-t="${esc(label)}"><img src="${esc(list[0])}" data-fb="${esc(list.slice(1).join('|'))}" alt="" loading="lazy" referrerpolicy="no-referrer"></div>`;
}
document.addEventListener('error', e => {
  const i = e.target; if (!(i instanceof HTMLImageElement) || !i.parentElement?.dataset?.t) return;
  const fb = (i.dataset.fb || '').split('|').filter(Boolean);
  if (fb.length) { i.dataset.fb = fb.slice(1).join('|'); i.src = fb[0]; }
  else { i.parentElement.classList.add('none'); i.remove(); }
}, true);
// Google renvoie parfois une petite image grise « pas de couverture » : on l'écarte
document.addEventListener('load', e => { const i = e.target; if (i instanceof HTMLImageElement && i.parentElement?.dataset?.t && i.naturalWidth > 0 && i.naturalWidth < 20) i.dispatchEvent(new Event('error')); }, true);
export function itemCover(it, g) {
  const c = (g?.cat?.tomes || []).find(x => x.t === it.tome && x.ean && x.ean === it.ean);
  const photo = /^data:image\//.test(it.couv || '') ? it.couv : '';
  return [photo, ...eanCovers(it.ean), photo ? '' : it.couv, c?.couv];
}
