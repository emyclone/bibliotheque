// Deux séries du même nom chez deux éditeurs différents (ex. Léviathan chez Kmics et chez Ki-oon) :
// au moment d'ajouter, l'appli demande s'il s'agit de la même série ou d'une autre édition.
import { $, baseName, esc } from './outils.js';
import { findEdition, rememberSameEdition } from './donnees.js';

// « Don Quichotte éd. » -> « Don Quichotte », « Éditions Glénat » -> « Glénat »
export const shortPub = e => String(e || '').replace(/(^|\s)([ée]ditions?|ed\.?|[ée]d\.)(?=\s|$)/ig, ' ').replace(/\s+/g, ' ').trim() || String(e || '').trim();
export const editionName = (serie, editeur) => `${baseName(serie)} (${shortPub(editeur)})`;

let answer = null;
function ask(serie, editeur, other) {
  $('#ed-txt').innerHTML = `Tu as déjà <b>${esc(other.serie)}</b>${other.editeur ? ` chez <b>${esc(other.editeur)}</b>` : ''}. Ce livre est chez <b>${esc(editeur)}</b> : est-ce la même série, ou une autre édition ?`;
  $('#ed-same').textContent = `Même série (« ${other.serie} »)`;
  $('#ed-other').textContent = `Autre édition : « ${editionName(serie, editeur)} »`;
  $('#ed-dlg').showModal();
  return new Promise(res => { answer = res; });
}
for (const [id, v] of [['#ed-same', 'same'], ['#ed-other', 'other'], ['#ed-cancel', null]]) $(id).addEventListener('click', () => { const r = answer; answer = null; $('#ed-dlg').close(); r && r(v); });
$('#ed-dlg').addEventListener('close', () => { const r = answer; answer = null; r && r(null); });

// nom de série à enregistrer pour ce livre, ou null si l'utilisateur annule
export async function resolveSerie(serie, editeur) {
  const { g, homonyme } = findEdition(serie, editeur);
  if (g || !homonyme || !editeur || !homonyme.editeur) return serie;
  const v = await ask(serie, editeur, homonyme);
  if (v === 'same') { rememberSameEdition(homonyme.serie, editeur); return homonyme.serie; }
  if (v === 'other') return editionName(serie, editeur);
  return null;
}
