// État partagé de l'appli : utilisateur, collection courante, livres, recherche, réglages d'affichage…
// Un seul objet, modifiable depuis n'importe quel module (S.search = …).
export const S = {
  me: null,                                  // utilisateur connecté
  cols: [],                                  // collections accessibles
  col: null,                                 // collection courante {id, ...}
  items: [],                                 // livres de la collection courante
  cats: new Map(),                           // listes de tomes par série (catalogue)
  filterType: 'Tous',                        // pastille de type choisie dans la liste
  search: '',                                // texte tapé dans la barre
  lot: [],                                   // livres scannés en attente
  form: { mode: 'new', id: null, lid: null }, // fiche ouverte
  view: {},                                  // réglages d'affichage
  previewG: null,
  gkey: '',
  lastExport: null,
  sync: {},                                  // dernière synchronisation : { items: {mode, recus}, cats: {...} }                          // date du dernier export CSV de la collection (meta/sauvegarde)                                  // clé Google Books facultative (Réglages)                            // série affichée en aperçu (pas encore dans la collection)
};
