// Page Statistiques
import { $, esc, euro, isSpecial, MOIS } from './outils.js';
import { active, groups } from './donnees.js';

/* ================= statistiques ================= */
export const pct = (a, b) => b ? Math.round(100 * a / b) : 0;
function hbars(rows, fmt = v => v) {
  const max = Math.max(1, ...rows.map(r => r.v));
  return `<div class="hb">${rows.map(r => `<div class="hb-r" title="${esc(r.l + ' : ' + fmt(r.v) + (r.tip ? ' · ' + r.tip : ''))}"><span class="hb-l">${esc(r.l)}</span><span class="hb-t"><i style="width:${Math.max(2, Math.round(100 * r.v / max))}%"></i></span><span class="hb-v">${esc(fmt(r.v))}</span></div>`).join('')}</div>`;
}
function countBy(list, key, val = () => 1) { const m = new Map(); for (const i of list) { const k = key(i) || '—'; m.set(k, (m.get(k) || 0) + val(i)); } return [...m.entries()].map(([l, v]) => ({ l, v })).sort((a, b) => b.v - a.v); }
export function renderStats() {
  const gs = groups(), act = active();
  const value = act.reduce((s, i) => s + (typeof i.prix === 'number' ? i.prix : 0), 0);
  const tomesOwned = gs.reduce((s, g) => s + g.tomes.size, 0), tomesRead = gs.reduce((s, g) => s + g.readT, 0);
  const withCat = gs.filter(g => g.cat?.tomes?.length && g.items.length);
  const complete = withCat.filter(g => !g.missing.length);
  const known = withCat.reduce((s, g) => s + g.total, 0), ownedKnown = withCat.reduce((s, g) => s + [...g.tomes.keys()].filter(t => Number.isInteger(t) && t <= g.total).length, 0);
  const loans = act.filter(i => i.prete).length, specials = act.filter(i => isSpecial(i.version)).length;
  const now = new Date(), thisMonth = act.filter(i => { const d = new Date(i.ajout || 0); return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth(); }).length;
  const kpi = [
    [act.length, 'livres', thisMonth ? `+${thisMonth} ce mois-ci` : ''],
    [gs.length, 'séries', complete.length ? `${complete.length} complète${complete.length > 1 ? 's' : ''}` : ''],
    [euro(value) || '0 €', 'valeur', act.length ? `${euro(value / act.length)} en moyenne` : ''],
    [pct(tomesRead, tomesOwned) + ' %', 'des tomes lus', `${tomesOwned - tomesRead} à lire`],
    [withCat.length ? pct(ownedKnown, known) + ' %' : '—', 'des tomes connus possédés', withCat.length ? `${ownedKnown} sur ${known}` : 'listes des tomes à charger'],
    [specials, 'éditions spéciales', loans ? `${loans} prêté${loans > 1 ? 's' : ''}` : '']
  ];
  $('#stp-kpi').innerHTML = kpi.map(([v, l, sub]) => `<div class="kpi"><b>${esc(v)}</b><span>${esc(l)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`).join('');

  // lecture
  $('#stp-read').innerHTML = tomesOwned ? `<div class="rbar" role="img" aria-label="${tomesRead} tomes lus sur ${tomesOwned}"><i class="r" style="width:${pct(tomesRead, tomesOwned)}%" title="${tomesRead} lus"></i><i style="width:${100 - pct(tomesRead, tomesOwned)}%" title="${tomesOwned - tomesRead} à lire"></i></div>
    <p class="rleg"><span><i class="dot r"></i>${tomesRead} lu${tomesRead > 1 ? 's' : ''}</span><span><i class="dot"></i>${tomesOwned - tomesRead} à lire</span></p>
    ${hbars(gs.filter(g => g.unread).sort((a, b) => b.unread - a.unread).slice(0, 5).map(g => ({ l: g.serie, v: g.unread })), v => v + ' à lire')}` : '<p class="muted">Pas encore de tomes.</p>';

  // ajouts des 12 derniers mois
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1); return { y: d.getFullYear(), m: d.getMonth(), n: 0, v: 0 }; });
  for (const i of act) { if (!i.ajout) continue; const d = new Date(i.ajout); const b = months.find(x => x.y === d.getFullYear() && x.m === d.getMonth()); if (b) { b.n++; b.v += typeof i.prix === 'number' ? i.prix : 0; } }
  const mmax = Math.max(1, ...months.map(x => x.n));
  $('#stp-months').innerHTML = `<div class="cols">${months.map(x => `<div class="col" title="${esc(MOIS[x.m] + ' ' + x.y + ' : ' + x.n + ' livre' + (x.n > 1 ? 's' : '') + (x.v ? ' · ' + euro(x.v) : ''))}"><span class="col-v">${x.n || ''}</span><span class="col-b"><i style="height:${x.n ? Math.max(4, Math.round(100 * x.n / mmax)) : 0}%"></i></span><span class="col-l">${['jan', 'fév', 'mar', 'avr', 'mai', 'jun', 'jul', 'aoû', 'sep', 'oct', 'nov', 'déc'][x.m]}</span></div>`).join('')}</div>`;

  $('#stp-types').innerHTML = hbars(countBy(act, i => i.type).slice(0, 8), v => v + ' livre' + (v > 1 ? 's' : ''));
  $('#stp-pubs').innerHTML = hbars(countBy(act, i => i.editeur).slice(0, 8), v => v + ' livre' + (v > 1 ? 's' : ''));
  $('#stp-vers').innerHTML = hbars(countBy(act, i => i.version || 'Normale').slice(0, 8), v => v + ' livre' + (v > 1 ? 's' : ''));
  $('#stp-big').innerHTML = hbars([...gs].sort((a, b) => b.tomes.size - a.tomes.size).filter(g => g.tomes.size).slice(0, 6).map(g => ({ l: g.serie, v: g.tomes.size, tip: euro(g.value) })), v => v + ' tome' + (v > 1 ? 's' : ''));

  // records
  const priciest = act.filter(i => typeof i.prix === 'number').sort((a, b) => b.prix - a.prix)[0];
  const first = act.filter(i => i.ajout).sort((a, b) => a.ajout - b.ajout)[0];
  const best = [...months].sort((a, b) => b.n - a.n)[0];
  const richest = [...gs].sort((a, b) => b.value - a.value)[0];
  const authors = countBy(act, i => (i.auteur || '').split(',')[0].trim()).filter(x => x.l !== '—')[0];
  const rec = [
    priciest && ['Livre le plus cher', `${priciest.serie}${typeof priciest.tome === 'number' ? ' T' + priciest.tome : ''} · ${priciest.version || 'Normale'}`, euro(priciest.prix)],
    richest?.value && ['Série la plus chère', richest.serie, euro(richest.value)],
    authors && ['Auteur le plus présent', authors.l, authors.v + ' livre' + (authors.v > 1 ? 's' : '')],
    best?.n && ['Meilleur mois (12 derniers)', MOIS[best.m] + ' ' + best.y, best.n + ' livre' + (best.n > 1 ? 's' : '')],
    first && ['Premier livre enregistré', `${first.serie}${typeof first.tome === 'number' ? ' T' + first.tome : ''}`, new Date(first.ajout).toLocaleDateString('fr-FR')]
  ].filter(Boolean);
  $('#stp-rec').innerHTML = rec.map(([a, b, c]) => `<div class="rec"><span>${esc(a)}</span><b title="${esc(b)}">${esc(b)}</b><small>${esc(c)}</small></div>`).join('') || '<p class="muted">Ajoute des livres pour voir tes records.</p>';
  const nUp = gs.reduce((n, g) => n + (g.upcoming?.length || 0), 0);
  $('#stp-ach').innerHTML = `<a class="btn" href="#achats">Voir la liste d'achats${nUp ? ` · ${nUp} tome${nUp > 1 ? 's' : ''} à paraître` : ''}</a>`;
}
