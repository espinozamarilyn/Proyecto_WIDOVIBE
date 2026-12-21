/* Wydovibe PWA: solo almacena recursos estáticos públicos. */
const CACHE_NAME = 'wydovibe-static-v1';
const PRECACHE_URLS = [
  '/offline.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-512-maskable.png',
  '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const nombres = await caches.keys();
    await Promise.all(nombres
      .filter((nombre) => nombre.startsWith('wydovibe-static-') && nombre !== CACHE_NAME)
      .map((nombre) => caches.delete(nombre)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const solicitud = event.request;
  if (solicitud.method !== 'GET') return;

  const url = new URL(solicitud.url);
  if (url.origin !== self.location.origin) return;

  // No interceptar ni almacenar API, sesiones, cargas de archivos o sockets.
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/socket.io/') ||
    url.pathname.startsWith('/uploads/') ||
    url.pathname.startsWith('/restablecer-contrasena/') ||
    url.pathname.startsWith('/recuperar-contrasena/')
  ) return;

  // Nunca guardar documentos HTML: las vistas autenticadas contienen datos privados.
  if (solicitud.mode === 'navigate') {
    event.respondWith(fetch(solicitud).catch(async () => {
      const paginaOffline = await caches.match('/offline.html');
      return paginaOffline || Response.error();
    }));
    return;
  }

  // Los recursos con query-string pueden representar contenido específico; no se cachean.
  if (url.search) return;

  const esRecursoEstatico =
    url.pathname.startsWith('/_astro/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/images/') ||
    url.pathname === '/favicon.svg' ||
    /\.(?:css|js|png|jpg|jpeg|webp|svg|woff2?)$/i.test(url.pathname);

  if (!esRecursoEstatico) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const almacenada = await cache.match(solicitud);
    if (almacenada) return almacenada;

    const respuesta = await fetch(solicitud);
    if (respuesta.ok && respuesta.type === 'basic') {
      await cache.put(solicitud, respuesta.clone());
    }
    return respuesta;
  })());
});
