// Synchronisation « par différence » d'une sous-collection Firestore (livres, listes de tomes).
//
// Avant : à chaque ouverture, l'appli écoutait TOUS les documents. Après une absence de plus d'environ
// 30 minutes, Firebase facture alors chaque document comme une lecture (3 000 livres = 3 000 lectures par ouverture,
// limite gratuite : 50 000 par jour).
// Maintenant :
//   1. on affiche tout de suite la copie locale de l'appareil (gratuite) ;
//   2. on ne demande au serveur que les documents modifiés (champ `maj` des livres, `modif` des listes) depuis la
//      dernière synchronisation réussie de CET appareil, moins 2 minutes pour les petits décalages d'horloge
//      (et non depuis la dernière modification connue : après un import de 3 000 livres datés de la même minute,
//      chaque ouverture aurait tout relu) ;
//   3. une fois par semaine (et sur un nouvel appareil), resynchro complète : elle rattrape tout ce qui aurait
//      pu échapper, par exemple un effacement fait par une ancienne version de l'appli ;
//   4. une suppression n'efface plus le document : elle le remplace par une « marque de suppression »
//      ({ supprime: true, maj/modif }) pour que les autres appareils l'apprennent par la même voie.
import { collection, getDocsFromCache, onSnapshot, query, where, doc, writeBatch } from '../firebase.js';
import { store } from './outils.js';

const SEMAINE = 7 * 864e5, MARGE = 2 * 60e3;
const mark = (field, extra = {}) => ({ supprime: true, [field]: Date.now(), ...extra });

// marque de suppression à écrire à la place d'un effacement
export const tombItem = () => mark('maj');
export const tombCat = () => mark('modif');

export function syncCollection({ fs, cid, name, field, onData, onMeta, onError }) {
  const ref = collection(fs, 'collections', cid, name);
  const key = `sync-${name}-${cid}`, seenKey = key + '-vu';   // dernière resynchro complète / dernier état serveur reçu
  let live = false;
  const remember = () => { if (live) store.set(seenKey, Date.now()); };
  let local = new Map(), unsub = null, stopped = false, backfilled = false;
  const info = { mode: '', recus: 0, quand: Date.now() };
  const emit = () => onData([...local.values()].filter(x => !x.supprime), info);
  (async () => {
    try { (await getDocsFromCache(ref)).docs.forEach(d => local.set(d.id, { id: d.id, ...d.data() })); } catch { /* pas de copie locale */ }
    if (stopped) return;
    const seen = +store.get(seenKey, 0) || 0;
    const full = !local.size || !seen || Date.now() - (+store.get(key, 0) || 0) > SEMAINE;
    const since = full ? 0 : seen - MARGE;
    info.mode = full ? 'complète' : 'par différence';
    if (local.size) emit();   // affichage immédiat depuis la copie locale
    unsub = onSnapshot(full ? ref : query(ref, where(field, '>', since)), { includeMetadataChanges: true }, snap => {
      const fromServer = !snap.metadata.fromCache;
      live = fromServer;
      if (fromServer) store.set(seenKey, Date.now());
      if (full) {
        // resynchro complète : la liste reçue fait foi
        local = new Map(snap.docs.map(d => [d.id, { id: d.id, ...d.data() }]));
        if (fromServer && !info.ok) { info.ok = true; info.recus = snap.size; store.set(key, Date.now()); }
      } else {
        for (const d of snap.docs) local.set(d.id, { id: d.id, ...d.data() });
        for (const ch of snap.docChanges()) if (ch.type === 'removed') local.delete(ch.doc.id);   // effacé sur le serveur
        if (fromServer) info.recus += snap.docChanges().filter(ch => ch.type !== 'removed').length;
      }
      onMeta && onMeta(snap.metadata);
      emit();
      if (fromServer && !backfilled) { backfilled = true; backfill(); }
    }, e => onError && onError(e));
  })();
  // anciennes fiches sans date de modification : on leur en donne une (une seule fois, à la première synchro)
  function backfill() {
    const todo = [...local.values()].filter(x => typeof x[field] !== 'number');
    for (let i = 0; i < todo.length; i += 400) {
      const b = writeBatch(fs);
      for (const x of todo.slice(i, i + 400)) b.update(doc(fs, 'collections', cid, name, x.id), { [field]: Date.now() });
      b.commit().catch(() => { backfilled = false; });
    }
  }
  // appli laissée ouverte longtemps sans changement : on note quand même que tout était à jour
  const onHide = () => { if (document.visibilityState === 'hidden') remember(); };
  document.addEventListener('visibilitychange', onHide);
  return () => { remember(); stopped = true; unsub && unsub(); document.removeEventListener('visibilitychange', onHide); };
}
