// Page d'accueil
import { $, esc, euro, fmtSortie, isSpecial, norm, slug } from './outils.js';
import { active, findGroup, groups } from './donnees.js';
import { coverHtml, itemCover } from './couvertures.js';
import { render } from './liste.js';
import { pct } from './stats.js';
import { achatsData } from './achats.js';
import { renderSaveReminder } from './reglages.js';

/* ================= accueil ================= */
export function renderHome() {
  renderSaveReminder();
  const gs = groups(), act = active();
  const value = act.reduce((s2, i) => s2 + (typeof i.prix === 'number' ? i.prix : 0), 0);
  const toRead = gs.reduce((n, g) => n + g.unread, 0);
  const { up, miss } = achatsData();
  const missN = miss.reduce((n, m) => n + m.ts.length, 0);
  const loans = act.filter(i => i.prete).length;
  $('#hp-empty').hidden = !!gs.length; $('#hp-full').hidden = !gs.length;
  if (!gs.length) return;
  $('#hp-kpi').innerHTML = [[act.length, 'livres'], [gs.length, 'séries'], [euro(value) || '0 €', 'valeur'], [toRead, 'à lire']].map(([v, l]) => `<div class="kpi"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
  const tiles = [
    ['#series', 'Mes séries', `${gs.length} série${gs.length > 1 ? 's' : ''}`, '<path d="M4 4h4v16H4zM10 4h4v16h-4zM16.5 4.5l3.8 1-3.9 15-3.8-1z"/>'],
    ['#achats', 'À acheter', [up.length ? `${up.length} à paraître` : '', missN ? `${missN} manquant${missN > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ') || 'Rien pour l’instant', '<path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H6.2"/><circle cx="9.5" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/>'],
    ['#stats', 'Statistiques', `${pct(gs.reduce((n, g) => n + g.readT, 0), gs.reduce((n, g) => n + g.tomes.size, 0))} % lus`, '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'],
    loans ? ['loans', 'Livres prêtés', `${loans} en cours`, '<path d="M7 7h10v10M17 7 7 17"/>'] : null
  ].filter(Boolean);
  $('#hp-tiles').innerHTML = tiles.map(([h, t, sub, ic]) => `${h === 'loans' ? '<button type="button" class="hcard" id="hp-loans">' : `<a class="hcard" href="${h}">`}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ic}</svg><span><b>${esc(t)}</b><small>${esc(sub)}</small></span><i aria-hidden="true">›</i>${h === 'loans' ? '</button>' : '</a>'}`).join('');
  // derniers ajouts
  const recent = act.filter(i => i.ajout).sort((a, b) => b.ajout - a.ajout).slice(0, 12);
  $('#hp-recent-w').hidden = !recent.length;
  $('#hp-recent').innerHTML = recent.map(i => { const g = findGroup(i.serie, false); return `<a class="rc" href="#serie-${esc(g?.slug || slug(norm(i.serie)))}" title="${esc(i.serie + (typeof i.tome === 'number' ? ' T' + i.tome : '') + ' · ' + (i.version || 'Normale'))}">${coverHtml(itemCover(i, g), typeof i.tome === 'number' ? 'T' + i.tome : '—')}<span class="rc-n">${esc(i.serie)}</span><span class="rc-t">${typeof i.tome === 'number' ? 'T' + esc(i.tome) : ''}${isSpecial(i.version) ? ' · ' + esc(i.version) : ''}</span></a>`; }).join('');
  // prochaines sorties
  $('#hp-up').innerHTML = up.length ? up.slice(0, 4).map(({ g, x }) => `<a class="up" href="#serie-${esc(g.slug)}"><span class="up-d">${esc(fmtSortie(x.sortie))}</span><span class="up-n"><b>${esc(g.serie)}</b> — T${esc(x.t)}</span><span class="up-p">${x.prix || g.prix ? esc(euro(x.prix ?? g.prix)) : ''}</span></a>`).join('') + (up.length > 4 ? `<a class="linkb" href="#achats">Voir les ${up.length} sorties</a>` : '')
    : '<p class="muted">Aucune sortie annoncée pour l’instant.</p>';
  // à lire
  const unread = gs.filter(g => g.unread).sort((a, b) => b.unread - a.unread).slice(0, 5);
  $('#hp-read-w').hidden = !unread.length;
  $('#hp-read').innerHTML = unread.map(g => `<a class="up" href="#serie-${esc(g.slug)}"><span class="up-n"><b>${esc(g.serie)}</b></span><span class="up-p">${g.unread} à lire</span></a>`).join('');
}
document.addEventListener('click', e => { if (e.target.closest('#hp-loans')) { history.pushState(null, '', '#series'); render(); $('#loans').hidden = false; $('#loans').scrollIntoView({ block: 'nearest' }); } });
function scrollRecent(dir) { const r = $('#hp-recent'); r.scrollBy({ left: dir * r.clientWidth * 0.8, behavior: 'smooth' }); }
$('#hp-prev').addEventListener('click', () => scrollRecent(-1));
$('#hp-next').addEventListener('click', () => scrollRecent(1));
$('#hp-recent').addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); scrollRecent(e.key === 'ArrowLeft' ? -1 : 1); } });
