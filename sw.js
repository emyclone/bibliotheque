// Garde l'appli disponible hors ligne (fichiers du site uniquement)
const CACHE = 'biblio-v16';
const FILES = ['./', 'index.html', 'style.css', 'js/accueil.js', 'js/achats.js', 'js/apparence.js', 'js/bases.js', 'js/catalogue.js', 'js/couvertures.js', 'js/donnees.js', 'js/editions.js', 'js/etat.js', 'js/fiche.js', 'js/liste.js', 'js/main.js', 'js/outils.js', 'js/recherche.js', 'js/reglages.js', 'js/scan.js', 'js/serie.js', 'js/stats.js', 'js/synchro.js', 'firebase.js', 'firebase-config.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // réseau d'abord (pour recevoir les mises à jour), cache si hors ligne
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
