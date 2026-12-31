/* مدارات القرآن — Service Worker.
   التخزين المسبق عند أول تحميل: الهيكل + نواة القراءة/البحث/المتشابهات فقط.
   الثقيل كسول فعلًا عند الطلب: ملف QAC الأصلي، معاني الكلمات، وملف سورة
   واحدة من التفسير النشط — وتُخزَّن بعد أول جلب لتعمل أوفلاين بعدها. */
const VERSION = 'madarat-quran-v3';
const SHELL = [
  './', './index.html', './styles.css', './app.js', './content.js', './manifest.webmanifest',
  './icons/icon.svg', './vendor/ts-fsrs/index.mjs', './vendor/ts-fsrs/constants-BFd8TK4z.mjs',
  './vendor/ts-fsrs/error.mjs', './vendor/ts-fsrs/fsrs-6-CsW_0HyY.mjs',
  './vendor/ts-fsrs/middlewares-BTDACQpv.mjs', './vendor/ts-fsrs/schema-BcQtDzN0.mjs',
  './vendor/ts-fsrs/schema-utils-D3LyFZWY.mjs',
  './vendor/srs-kit/index.js', './vendor/srs-kit/middleware/index.js',
  './vendor/srs-kit/chrono/date/index.js', './vendor/srs-kit/chrono/numeric/index.js',
  './vendor/srs-kit/chrono/temporal-instant/index.js',
  './vendor/srs-kit/define-chrono-C3QDeBIF.js', './vendor/srs-kit/middleware-DRu8gnqy.js',
  './vendor/srs-kit/scheduler-B7ow3Zw2.js', './vendor/srs-kit/schema-DqIdTp8W.js',
  './vendor/srs-kit/state-NPwq38gs.js', './vendor/srs-kit/status-aJAVjOeP.js',
  './vendor/srs-kit/model/index.js', './vendor/srs-kit/primitives/index.js',
  './vendor/srs-kit/schema/index.js', './vendor/srs-kit/scheduler/index.js',
  './vendor/srs-kit/chrono/index.js',
];
const CORE_DATA = [
  './data/quran.json.gz.b64', './data/mutashabihat.json.gz.b64',
  './data/search-index.json.gz.b64', './data/provenance.json.gz.b64', './data/meta-extra.json.gz.b64',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await Promise.allSettled([...SHELL, ...CORE_DATA].map((url) => cache.add(url)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n !== VERSION).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;
  /* بث التلاوة من مصدره: لا تخزين ولا إعادة توزيع */
  if (url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate') {
    event.respondWith((async () => {
      try { return await fetch(event.request); }
      catch { return (await caches.match('./index.html')) || Response.error(); }
    })());
    return;
  }
  /* كاش أولًا دون إعادة جلب: النواة من التخزين المسبق، والكسول يُجلب مرة
     عند أول طلب ثم يبقى على الجهاز (لا دفع شبكة متكرر لملفات ثقيلة) */
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(event.request, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const res = await fetch(event.request);
      if (res.ok) cache.put(event.request, res.clone());
      return res;
    } catch { return Response.error(); }
  })());
});
