/* مدارات القرآن — واجهة PWA عربية RTL، فانيلا JS دون إطار ودون خطوة بناء.
   عقد البيانات المستهلَك من data/ (يبنيه Agent البيانات بالتوازي):
   quran.json {surahs:[{n,name,ayahCount,revelation,page,juz}], ayahs:[{s,a,g,t,simple,page,juz,hizb,sajda}]}
   words.json صرف QAC مدمج + فهرس جذور {root:{count,positions}}
   tafsir-{slug}.json خريطة verse_key->نص | mutashabihat.json مجموعات {verses[],score,diffs,rule?}
   search-index.json نص مطبَّع لكل آية + فهرس جذور مطبَّعة | provenance.json مصادر ورخص وبصمات وأحجام
   كل قارئ بيانات دفاعي: يقبل الصيغ القريبة من العقد ويعلن الغياب بهدوء بدل الانهيار. */
import { fsrs, createEmptyCard, Rating, generatorParameters } from './vendor/ts-fsrs/index.mjs';
import { EDU_LABEL, DUA_CATS, DUAS, TOPICS, READING_PATHS, AYAH_POOL, STORIES,
         TAJWEED, TAJWEED_NOTE, QIRAAT_READERS, QIRAAT_VARIANTS, QIRAAT_SOURCE } from './content.js';

const $ = (s, r = document) => r.querySelector(s);
const app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const arNum = (n) => Number(n).toLocaleString('ar-EG');
const key = (s, a) => `${s}:${a}`;

/* ---------- التخزين المحلي (على الجهاز فقط) ---------- */
const STORE_KEY = 'madarat-quran-v1';
const store = (() => {
  let data = { bookmarks: [], notes: {}, last: null, cards: [], reviewLog: [],
               favDuas: [], favStories: [], doneLessons: [], quizBest: {},
               settings: { theme: '', fontScale: 1, retention: 0.9, reciter: 'ar.alafasy' } };
  try { Object.assign(data, JSON.parse(localStorage.getItem(STORE_KEY) || '{}')); } catch { /* بداية نظيفة */ }
  data.favDuas = data.favDuas || []; data.favStories = data.favStories || [];
  data.doneLessons = data.doneLessons || []; data.quizBest = data.quizBest || {};
  data.settings = { theme: '', fontScale: 1, retention: 0.9, reciter: 'ar.alafasy', ...(data.settings || {}) };
  return {
    get data() { return data; },
    save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch { toast('تعذّر الحفظ على الجهاز (مساحة ممتلئة؟)'); } },
    replace(next) { data = next; this.save(); },
  };
})();

/* ---------- تطبيع البحث (فهرس فقط، لا يمس النص المعروض) ---------- */
function normalize(s) {
  return String(s ?? '')
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ء/g, '')
    .replace(/\s+/g, ' ').trim();
}

/* ---------- تحميل البيانات ---------- */
const DB = { quran: null, surahMap: new Map(), ayahMap: new Map(), bySurah: new Map(),
             words: null, meanings: null, muta: null, searchIdx: null, provenance: null, metaExtra: null, tafsirs: new Map() };
const cache = {};
async function fetchGzText(path) {
  const r = await fetch(path + '.gz.b64');
  if (!r.ok) return null;
  const b64 = (await r.text()).trim();
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const stream = new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}
function loadJSON(path) {
  if (!cache[path]) cache[path] = fetchGzText(path).then((t) => (t ? JSON.parse(t) : null)).catch(() => null);
  return cache[path];
}
async function loadQuran() {
  if (DB.quran) return DB.quran;
  const raw = await loadJSON('data/quran.json');
  if (!raw || !Array.isArray(raw.ayahs)) return null;
  DB.quran = raw;
  for (const s of raw.surahs || []) DB.surahMap.set(+s.n, s);
  for (const v of raw.ayahs) {
    DB.ayahMap.set(key(v.s, v.a), v);
    if (!DB.bySurah.has(+v.s)) DB.bySurah.set(+v.s, []);
    DB.bySurah.get(+v.s).push(v);
  }
  for (const list of DB.bySurah.values()) list.sort((x, y) => x.a - y.a);
  return raw;
}
const surahName = (n) => DB.surahMap.get(+n)?.name || `سورة ${arNum(n)}`;
const ayahOf = (s, a) => DB.ayahMap.get(key(s, a));

/* كلمات/جذور: يُشحن ملف QAC الأصلي حرفيًا (ترويسته تمنع التغيير) ويُفكّ
   Buckwalter ويُبنى الفهرس هنا في متصفح المستخدم وقت التشغيل؛ لا ملف مشتق
   محوَّل يُعاد توزيعه. التحميل كسول: عند أول حاجة للمعجم/البحث بالجذر فقط. */
const BW = {"'":"ء","|":"آ",">":"أ","&":"ؤ","<":"إ","}":"ئ","A":"ا","b":"ب","p":"ة","t":"ت","v":"ث","j":"ج","H":"ح","x":"خ","d":"د","*":"ذ","r":"ر","z":"ز","s":"س","$":"ش","S":"ص","D":"ض","T":"ط","Z":"ظ","E":"ع","g":"غ","f":"ف","q":"ق","k":"ك","l":"ل","m":"م","n":"ن","h":"ه","w":"و","Y":"ى","y":"ي","F":"ً","N":"ٌ","K":"ٍ","a":"َ","u":"ُ","i":"ِ","~":"ّ","o":"ْ","`":"ٰ","{":"ٱ","^":"ٓ","#":"ٔ","_":"ـ","@":"۟",'"':"۠","[":"ۢ","]":"ۭ",",":"ۥ",".":"ۦ",":":"ۜ",";":"ۣ","!":"ۨ","%":"۬","+":"۫","-":"۪"," ":" "};
const bwAr = (x) => x ? x.replace(/\d+$/,'').split('').map((c) => BW[c] ?? c).join('') : '';
const POS_AR = {N:'اسم',PN:'اسم علم',ADJ:'صفة',V:'فعل',P:'حرف جر',PRON:'ضمير',DEM:'اسم إشارة',REL:'اسم موصول',DET:'أداة تعريف',CONJ:'حرف عطف',NEG:'حرف نفي',ACC:'حرف نصب/توكيد',EMPH:'لام توكيد',T:'ظرف زمان',LOC:'ظرف مكان',COND:'أداة شرط',INTG:'أداة استفهام',SUB:'حرف مصدري',RES:'حرف استئناف/حصر',CERT:'حرف تحقيق',VOC:'حرف نداء',RSLT:'حرف جواب',PRO:'حرف نهي',PRP:'حرف غاية/تعليل',CIRC:'واو حال',SUP:'حرف زائد',PREV:'حرف ردع',FUT:'حرف استقبال',RET:'حرف إضراب',EXP:'حرف استثناء',INC:'حرف ابتداء',CAUS:'حرف سببية',IMPV:'فعل أمر',EXL:'حرف تنبيه',AMD:'حرف استدراك',INT:'حرف تفسير',ANS:'حرف جواب',EXH:'حرف تحضيض',SUR:'حرف فجاءة',AVR:'حرف ردع',INL:'حروف مقطعة',EQ:'همزة تسوية',COM:'واو معية',IMPN:'اسم فعل أمر',REM:'حرف استئناف'};
async function loadWords() {
  if (DB.words) return DB.words;
  if (!cache.qac) cache.qac = Promise.all([1,2,3].map((i) =>
      fetch(`data/qac-part${i}.txt`).then((r) => (r.ok ? r.text() : null))))
    .then((ps) => (ps.every(Boolean) ? ps.join('') : null)).catch(() => null);
  const text = await cache.qac;
  if (!text) return null;
  const byKey = new Map();
  for (const line of text.split('\n')) {
    if (!line || line[0] === '#' || line.startsWith('LOCATION')) continue;
    const p = line.split('\t'); if (p.length < 4) continue;
    const [sv, av, wv] = p[0].slice(1, -1).split(':').map(Number);
    const k = `${sv}:${av}:${wv}`;
    let rec = byKey.get(k);
    if (!rec) { rec = { s: sv, a: av, w: wv, formBw: '', stems: [] }; byKey.set(k, rec); }
    rec.formBw += p[1];
    if (p[3].startsWith('STEM')) {
      const g = (re) => (p[3].match(re) || [])[1] || '';
      rec.stems.push({ pos: g(/POS:([^|]+)/) || p[2], root: g(/ROOT:([^|]+)/), lemma: g(/LEM:([^|]+)/) });
    }
  }
  const wordList = [], roots = new Map(), byVerse = new Map(), formIndex = new Map(), rootNorm = new Map();
  for (const rec of byKey.values()) {
    const main = rec.stems.find((st) => st.root || st.lemma) || rec.stems[0] || { pos: 'N', root: '', lemma: '' };
    const w = { s: rec.s, a: rec.a, w: rec.w, form: bwAr(rec.formBw),
      root: bwAr(main.root), lemma: bwAr(main.lemma), posTag: main.pos, meaning: '' };
    wordList.push(w);
    const vk = key(w.s, w.a);
    if (!byVerse.has(vk)) byVerse.set(vk, []);
    byVerse.get(vk).push(w);
    const nf = normalize(w.form);
    if (!formIndex.has(nf)) formIndex.set(nf, []);
    formIndex.get(nf).push(w);
    const seenRoots = new Set();
    for (const st of rec.stems) {
      if (!st.root) continue;
      const root = bwAr(st.root);
      if (seenRoots.has(root)) continue;
      seenRoots.add(root);
      if (!roots.has(root)) { roots.set(root, { root, count: 0, positions: [] });
        rootNorm.set(normalize(root).replace(/\s/g, ''), roots.get(root)); }
      const r = roots.get(root); r.count++; r.positions.push({ s: w.s, a: w.a, w: w.w });
    }
  }
  for (const list of byVerse.values()) list.sort((x, y) => x.w - y.w);
  DB.words = { wordList, roots, byVerse, formIndex, rootNorm };
  return DB.words;
}
/* معاني الكلمات الغريبة (Quranpedia) — تحميل كسول عند عرض كلمات آية */
async function loadMeanings() {
  if (DB.meanings) return DB.meanings;
  DB.meanings = await loadJSON('data/meanings.json');
  return DB.meanings;
}

async function loadMuta() {
  if (DB.muta) return DB.muta;
  const raw = await loadJSON('data/mutashabihat.json');
  if (!raw) return null;
  const groups = Array.isArray(raw) ? raw : (raw.groups || raw.mutashabihat || []);
  DB.muta = groups.map((g) => ({
    verses: (g.verses || g.ayahs || []).map((v) => typeof v === 'string'
      ? v : key(v.s ?? v.surah, v.a ?? v.ayah)),
    score: g.score ?? g.similarity, diffs: g.diffs, diffsRef: g.diffsRef, tokens: g.tokens,
    reference: g.reference, shared: g.shared, rule: g.rule || '', type: g.type || '',
  })).filter((g) => g.verses.length > 1);
  return DB.muta;
}

async function loadSearchIdx() {
  if (DB.searchIdx) return DB.searchIdx;
  const raw = await loadJSON('data/search-index.json');
  if (!raw) return null;
  const texts = new Map();
  const put = (s, a, t) => { if (s && a && t) texts.set(key(s, a), normalize(t)); };
  if (Array.isArray(raw.ayahs)) {
    if (typeof raw.ayahs[0] === 'string') {
      await loadQuran();
      const order = DB.quran ? DB.quran.ayahs : [];
      raw.ayahs.forEach((t, gi) => { const v = order[gi]; if (v && t) texts.set(key(v.s, v.a), t); }); /* مطبَّع أصلًا في الملف */
    } else for (const v of raw.ayahs) put(v.s, v.a, v.text ?? v.normalized ?? v.n ?? v.simple);
  }
  if (raw.verses && typeof raw.verses === 'object')
    for (const [k, t] of Object.entries(raw.verses)) { const [s, a] = k.split(':').map(Number); put(s, a, typeof t === 'string' ? t : t?.text); }
  if (Array.isArray(raw)) for (const v of raw) put(v.s, v.a, v.text ?? v.normalized);
  DB.searchIdx = { texts, roots: raw.roots || raw.rootIndex || null };
  return DB.searchIdx;
}

async function loadProvenance() {
  if (DB.provenance) return DB.provenance;
  DB.provenance = await loadJSON('data/provenance.json');
  return DB.provenance;
}

/* التفاسير محسومة بقرار وكيل القرار 2026-12-31 (سجل-قرارات-وكيل-القرار.md):
   البغوي وابن كثير عاملان؛ الجلالين مستبعد من الشحن لفجواته فوق حد القبول. */
const TAFSIR_LABELS = {
  'ar-tafsir-muyassar': 'التفسير الميسّر', 'muyassar': 'التفسير الميسّر',
  'ar-tafsir-ibn-kathir': 'تفسير ابن كثير', 'ibn-kathir': 'تفسير ابن كثير',
  'ar-tafsir-al-saddi': 'تفسير السعدي', 'al-saddi': 'تفسير السعدي', 'saddi': 'تفسير السعدي',
  'ar-tafsir-al-baghawi': 'تفسير البغوي', 'ar-tafsir-al-jalalayn': 'تفسير الجلالين', 'ar-tafsir-al-qurtubi': 'تفسير القرطبي',
};
const TAFSIR_CANDIDATES = ['ar-tafsir-muyassar', 'ar-tafsir-ibn-kathir', 'ar-tafsir-al-saddi'];
/* الجلالين مستبعد من الشحن بقرار وكيل القرار: فجواته 226/6236 (3.62%) فوق حد قبول 0.5% في المواصفة §16؛ بياناته باقية في المشروع دون حذف */
const TAFSIR_SLUGS = ['ar-tafsir-al-baghawi', 'ar-tafsir-ibn-kathir'];
async function loadTafsirs(activeSlug, surah) {
  /* تحميل كسول حقيقي: ملف سورة واحدة من التفسير النشط فقط عند الطلب */
  const slug = TAFSIR_SLUGS.includes(activeSlug) ? activeSlug : TAFSIR_SLUGS[0];
  const ck = `${slug}:${surah}`;
  if (!DB.tafsirs.has(ck)) {
    const raw = await loadJSON(`data/tafsir/${slug}/${surah}.json`);
    DB.tafsirs.set(ck, { slug, name: TAFSIR_LABELS[slug] || slug,
      map: (raw && typeof raw === 'object') ? raw : null });
  }
  return TAFSIR_SLUGS.map((x) => DB.tafsirs.get(`${x}:${surah}`) ||
    { slug: x, name: TAFSIR_LABELS[x] || x, map: null });
}
function tafsirText(t, s, a) {
  if (!t) return null;
  const direct = t.map[key(s, a)];
  if (direct != null) return typeof direct === 'string' ? direct : (direct.text ?? null);
  for (const [k, v] of Object.entries(t.map)) { /* مدى مثل 2:255-257 أو 2:255-2:257 */
    const m = k.match(/^(\d+):(\d+)-(\d+)$/) || k.match(/^(\d+):(\d+)-(\d+):(\d+)$/);
    if (!m) continue;
    const from = +m[2], to = m.length === 5 ? +m[4] : +m[3];
    if (+m[1] === +s && a >= from && a <= to)
      return (typeof v === 'string' ? v : v?.text ?? '') + `\n(هذا الشرح يغطي الآيات ${arNum(from)}–${arNum(to)} من السورة)`;
  }
  return null;
}

/* ---------- عناصر واجهة مشتركة ---------- */
let toastTimer;
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 3400);
}
const loadingHTML = `<div class="skeleton" aria-label="جارٍ التحميل"><div class="sk sk-title"></div>
  <div class="sk sk-line"></div><div class="sk sk-line short"></div><div class="sk sk-card"></div></div>`;
const noDataHTML = (what) => `<div class="empty"><p><b>${esc(what)} لم تصل بعد.</b></p>
  <p>ملفات البيانات في <span dir="ltr">data/</span> تُبنى الآن بالتوازي؛ ستظهر هنا تلقائيًا عند اكتمالها دون تحديث الواجهة.</p>
  <p><a class="btn" href="#/">العودة للرئيسية</a></p></div>`;
function setNav(name) {
  document.querySelectorAll('[data-nav]').forEach((a) =>
    a.classList.toggle('active', a.dataset.nav === name));
}
function verseRef(s, a) { return `${surahName(s)} ${arNum(a)}`; }
function snippet(s, a, max = 220) {
  const v = ayahOf(s, a); if (!v) return '';
  const t = v.t || v.simple || '';
  return t.length > max ? t.slice(0, max) + '…' : t;
}
/* نظام أيقونات مدارية موحد (SVG خطي واحد الأسلوب، لا رموز يونيكود متنافرة) */
const ICONS = {
  home: '<circle cx="12" cy="12" r="3.2"/><ellipse cx="12" cy="12" rx="10" ry="4.6" transform="rotate(-24 12 12)"/><circle cx="20.4" cy="8.2" r="1.5" fill="currentColor" stroke="none"/>',
  mushaf: '<path d="M12 5.5C10 3.8 7 3.4 4 4.2v14c3-.8 6-.4 8 1.3 2-1.7 5-2.1 8-1.3v-14c-3-.8-6-.4-8 1.3z"/><path d="M12 5.5v14"/>',
  tafsir: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17M3.5 12h17M6 6c4 3.4 8 3.4 12 0M6 18c4-3.4 8-3.4 12 0"/>',
  hifz: '<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 3.8v4h-4"/><circle cx="12" cy="12" r="2.4"/>',
  dua: '<path d="M12 20.5c-4.8-2.2-7.5-5-7.5-9V5.2L12 3l7.5 2.2v6.3c0 4-2.7 6.8-7.5 9z"/><circle cx="12" cy="11" r="3"/>',
  stories: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/><path d="M8.5 7.5h7M8.5 11h5"/>',
  lexicon: '<circle cx="12" cy="12" r="2.6"/><circle cx="12" cy="4.6" r="1.7"/><circle cx="19" cy="16.5" r="1.7"/><circle cx="5" cy="16.5" r="1.7"/><path d="M12 7.3v2.1M16.8 15l-2.2-1.2M7.2 15l2.2-1.2"/>',
  muta: '<path d="M4 7c3-2.4 5.3-2.4 8 0s5 2.4 8 0"/><path d="M4 12c3-2.4 5.3-2.4 8 0s5 2.4 8 0"/><path d="M4 17c3-2.4 5.3-2.4 8 0s5 2.4 8 0"/>',
  tajweed: '<path d="M4 10v4h3.5L12 18V6L7.5 10z"/><path d="M15.5 9.5a4 4 0 0 1 0 5M18 7a7.5 7.5 0 0 1 0 10"/>',
  qiraat: '<circle cx="7" cy="12" r="4.5"/><circle cx="17" cy="12" r="4.5"/>',
  explore: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/>',
  marks: '<path d="M6 21V4h11l-2.5 4L17 12H6"/>',
  sources: '<path d="M12 3v18M5 7h14M5 7l-2.5 6a4.2 4.2 0 0 0 5 0zM19 7l-2.5 6a4.2 4.2 0 0 0 5 0zM8 21h8"/>',
};
const icon = (name, cls = 'ico-svg') =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
     stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.home}</svg>`;
const eduNote = `<p class="notice"><b>وسم المادة:</b> ${esc(EDU_LABEL)}.</p>`;
function rangeText(s, from, to) {
  const parts = [];
  for (let a = from; a <= to; a++) { const v = ayahOf(s, a); if (v) parts.push(`${esc(v.t)} <span class="end">﴿${arNum(a)}﴾</span>`); }
  return parts.join(' ');
}
const refLabel = (s, from, to) => `سورة ${verseRef(s, from)}${to > from ? '–' + arNum(to) : ''}`;

/* ---------- الصوت: بث AlQuran Cloud آية-بآية، دون تنزيل أو إعادة توزيع ---------- */
const RECITERS = [
  { id: 'ar.alafasy', name: 'مشاري راشد العفاسي' },
  { id: 'ar.husary', name: 'محمود خليل الحصري' },
  { id: 'ar.minshawi', name: 'محمد صديق المنشاوي' },
  { id: 'ar.abdulbasitmurattal', name: 'عبد الباسط عبد الصمد (مرتل)' },
  { id: 'ar.ahmedajamy', name: 'أحمد بن علي العجمي' },
  { id: 'ar.hanirifai', name: 'هاني الرفاعي' },
];
const RECITER = RECITERS[0]; // الافتراضي محسوم بقرار وكيل القرار 2026-12-31، والتبديل للمستخدم
const reciter = () => RECITERS.find((r) => r.id === store.data.settings.reciter) || RECITER;
const audio = { el: new Audio(), current: null, queue: [] };
audio.el.preload = 'none';
function playAyah(s, a) {
  const v = ayahOf(s, a);
  if (!v?.g) { toast('رقم الآية العالمي غير متاح في البيانات بعد'); return; }
  if (!navigator.onLine) { toast('التلاوة تحتاج اتصالًا؛ القراءة والحفظ يعملان دون اتصال'); return; }
  audio.current = { s, a };
  audio.el.src = `https://cdn.islamic.network/quran/audio/128/${reciter().id}/${v.g}.mp3`;
  audio.el.play().then(() => {
    $('#audiobar').hidden = false;
    $('#audioLabel').textContent = `تلاوة ${verseRef(s, a)} — ${reciter().name}`;
    $('#audioToggle').textContent = 'إيقاف مؤقت';
    document.querySelectorAll('.ayah.playing').forEach((e) => e.classList.remove('playing'));
    document.querySelector(`.ayah[data-s="${s}"][data-a="${a}"]`)?.classList.add('playing');
  }).catch(() => toast('تعذّر تشغيل التلاوة الآن؛ تحقق من الاتصال'));
}
audio.el.addEventListener('ended', () => {
  document.querySelectorAll('.ayah.playing').forEach((e) => e.classList.remove('playing'));
  const next = audio.queue.shift();
  if (next) { playAyah(next[0], next[1]); return; }
  $('#audiobar').hidden = true; audio.current = null;
});
function playRange(s, from, to) {
  audio.queue = [];
  for (let a = from + 1; a <= to; a++) audio.queue.push([s, a]);
  playAyah(s, from);
}
audio.el.addEventListener('error', () => {
  if (audio.current) toast('انقطع بث التلاوة؛ القراءة لم تتأثر');
  $('#audiobar').hidden = true; audio.current = null;
});
$('#audioToggle').addEventListener('click', () => {
  if (audio.el.paused) { audio.el.play(); $('#audioToggle').textContent = 'إيقاف مؤقت'; }
  else { audio.el.pause(); $('#audioToggle').textContent = 'استئناف'; }
});
$('#audioStop').addEventListener('click', () => {
  audio.el.pause(); audio.el.removeAttribute('src'); audio.current = null; audio.queue = [];
  $('#audiobar').hidden = true;
  document.querySelectorAll('.ayah.playing').forEach((e) => e.classList.remove('playing'));
});

/* ---------- لوحة أفعال الآية ---------- */
let sheetVerse = null;
function openSheet(s, a) {
  sheetVerse = { s, a };
  store.data.last = { s, a, ts: Date.now() }; store.save();
  $('#sheetTitle').textContent = `سورة ${verseRef(s, a)}`;
  $('#sheetAyah').textContent = ayahOf(s, a)?.t || '';
  const marked = store.data.bookmarks.some((b) => b.s === s && b.a === a);
  const acts = [
    ['tafsir', 'التفسير'], ['words', 'معاني الكلمات'], ['muta', 'المتشابهات'],
    ['listen', 'استماع'], ['mark', marked ? 'إزالة العلامة' : 'علامة'],
    ['note', 'ملاحظة'], ['hifz', 'إضافة للحفظ'], ['copy', 'نسخ مع الإسناد'],
    ['explore', 'شبكة علاقات الآية'],
  ];
  $('#sheetActions').innerHTML = acts.map(([act, label]) =>
    `<button class="btn" type="button" data-sheet="${act}">${label}</button>`).join('');
  $('#sheetNote').hidden = true;
  $('#noteText').value = store.data.notes[key(s, a)] || '';
  const dlg = $('#sheet');
  if (!dlg.open) dlg.showModal();
}
$('#sheetClose').addEventListener('click', () => $('#sheet').close());
$('#sheetActions').addEventListener('click', (e) => {
  const act = e.target.closest('[data-sheet]')?.dataset.sheet;
  if (!act || !sheetVerse) return;
  const { s, a } = sheetVerse;
  if (act === 'note') { $('#sheetNote').hidden = false; $('#noteText').focus(); return; }
  if (act === 'listen') { playAyah(s, a); return; }
  if (act === 'mark') {
    const i = store.data.bookmarks.findIndex((b) => b.s === s && b.a === a);
    if (i >= 0) { store.data.bookmarks.splice(i, 1); toast('أُزيلت العلامة'); }
    else { store.data.bookmarks.push({ s, a, ts: Date.now() }); toast('حُفظت العلامة على جهازك'); }
    store.save(); openSheet(s, a); return;
  }
  if (act === 'copy') {
    const text = `﴿${ayahOf(s, a)?.t || ''}﴾ [سورة ${verseRef(s, a)}] — نص Tanzil (CC BY 3.0) عبر مدارات القرآن`;
    navigator.clipboard?.writeText(text).then(() => toast('نُسخت الآية مع إسنادها'))
      .catch(() => toast('تعذّر النسخ في هذا المتصفح'));
    return;
  }
  if (act === 'hifz') { addCard(s, a, a); $('#sheet').close(); return; }
  $('#sheet').close();
  if (act === 'tafsir') location.hash = `#/tafsir/${s}/${a}`;
  if (act === 'words') location.hash = `#/lexicon?verse=${s}:${a}`;
  if (act === 'muta') location.hash = `#/mutashabihat?verse=${s}:${a}`;
  if (act === 'explore') location.hash = `#/explore?verse=${s}:${a}`;
});
$('#noteSave').addEventListener('click', () => {
  if (!sheetVerse) return;
  const t = $('#noteText').value.trim();
  if (t) store.data.notes[key(sheetVerse.s, sheetVerse.a)] = t;
  else delete store.data.notes[key(sheetVerse.s, sheetVerse.a)];
  store.save(); toast('حُفظت الملاحظة على جهازك'); $('#sheet').close();
});
$('#noteDelete').addEventListener('click', () => {
  if (!sheetVerse) return;
  delete store.data.notes[key(sheetVerse.s, sheetVerse.a)];
  store.save(); $('#noteText').value = ''; toast('حُذفت الملاحظة');
});

/* ---------- الرئيسية ---------- */
/* دمج المديات المتداخلة: ٩٨ بطاقة تصنيف، ٨٦ مدى فريدًا، وبعد دمج كل مدى
   محتوى في مدى أطول يبقى ٧٠ دعاءً في عرض «الكل» بلا تكرار ولا تداخل. */
const DUA_RANGES = [...new Map(DUAS.map((d) => [`${d[0]}:${d[1]}-${d[2]}`, d])).values()];
const DUA_MERGED = new Set(DUA_RANGES
  .filter((d) => !DUA_RANGES.some((o) => o !== d && o[0] === d[0] && o[1] <= d[1] && d[2] <= o[2]))
  .map((d) => `${d[0]}:${d[1]}-${d[2]}`));
const DUA_UNIQUE = DUA_MERGED.size;
const TOPIC_LINKS = TOPICS.reduce((n, t) => n + t[4].length, 0);
const SECTIONS = [
  ['#/surahs', 'mushaf', 'المصحف', '١١٤ سورة بصفحة وجزء وحزب وربع وقراء'],
  ['#/tafsir/1/1', 'tafsir', 'التفسير', 'البغوي وابن كثير ومقارنة جنبًا إلى جنب'],
  ['#/hifz', 'hifz', 'الحفظ', 'تكرار متباعد FSRS وسلسلة أيام وإحصاء'],
  ['#/duas', 'dua', 'أدعية القرآن', `${arNum(DUA_UNIQUE)} دعاءً مدمجًا بلا تداخل في ٨ تصنيفات (${arNum(DUAS.length)} بطاقة تصنيف)`],
  ['#/stories', 'stories', 'قصص القرآن', `${arNum(STORIES.length)} قصة بملخصات تعليمية ومواضعها`],
  ['#/lexicon', 'lexicon', 'المعجم', 'جذور ومشتقات ومواضع ومعاني غريبة'],
  ['#/mutashabihat', 'muta', 'المتشابهات', '٣٤٧ مجموعة وتدريب «أي موضع هذا؟»'],
  ['#/tajweed', 'tajweed', 'التجويد', '١٤ درسًا بأمثلة موثقة وتدريبات'],
  ['#/qiraat', 'qiraat', 'القراءات', `٧ قراء و${arNum(QIRAAT_VARIANTS.length)} فرقًا بمصدر وحالة مراجعة لكل فرق`],
  ['#/explore', 'explore', 'الاستكشاف', `${arNum(TOPICS.length)} موضوعًا و${arNum(TOPIC_LINKS)} ربطًا وشبكة علاقات كل آية`],
];
/* المشهد المداري الحي: المصحف في المركز وحده (لا عقدة مكررة له) والأقسام
   التسعة الباقية عقدًا على مدارين حوله،
   دوران بطيء وقور بـCSS transform فقط (لا إعادة تخطيط)، يتوقف عند تقليل
   الحركة وعند التمرير فوقه أو تركيزه، والعقد روابط حقيقية بلوحة المفاتيح. */
function orbitalScene() {
  const rings = [SECTIONS.slice(1, 6), SECTIONS.slice(6, 10)];
  const radii = [50, 82]; // نسبة من نصف قطر المشهد
  const nodes = rings.map((ring, ri) => ring.map(([href, ico, name], i) => {
    const ang = (360 / ring.length) * i + ri * 36 - 90;
    return `<span class="orbit-node" style="--r:${radii[ri]};--a:${ang}deg">
      <a href="${href}" aria-label="قسم ${name}"><span class="orbit-ico">${icon(ico)}</span>
      <span class="orbit-label">${name}</span></a></span>`;
  }).join('')).join('');
  return `<div class="orbital" role="navigation" aria-label="أقسام مدارات القرآن التسعة على مدارين حول المصحف في المركز">
    <svg class="orbital-rings" viewBox="0 0 200 200" aria-hidden="true">
      <g fill="none" stroke="var(--gold)" stroke-width=".7">
        <circle cx="100" cy="100" r="50" opacity=".5"/><circle cx="100" cy="100" r="82" opacity=".35"/>
        <ellipse cx="100" cy="100" rx="86" ry="86" opacity=".18" stroke-dasharray="2 5"/>
      </g>
      <g fill="var(--gold)" opacity=".7">
        <circle cx="38" cy="52" r="1.1"/><circle cx="168" cy="38" r="1.3"/><circle cx="182" cy="150" r="1"/>
        <circle cx="24" cy="158" r="1.2"/><circle cx="150" cy="182" r=".9"/><circle cx="58" cy="186" r="1"/>
      </g>
    </svg>
    <div class="orbital-spin">${nodes}</div>
    <a class="orbital-core" href="#/surahs" aria-label="المصحف — مركز المدارات">
      ${icon('mushaf')}<b>المصحف</b><span>٦٢٣٦ آية</span></a>
  </div>`;
}
function ayahOfDay() {
  const now = new Date();
  const day = Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 864e5);
  return AYAH_POOL[day % AYAH_POOL.length];
}
async function viewHome() {
  setNav('home');
  const last = store.data.last;
  const due = store.data.cards.filter((c) => !c.suspended && new Date(c.fsrs.due) <= new Date()).length;
  const [ds, da] = ayahOfDay();
  const duaDay = DUAS[Math.floor(Date.now() / 864e5) % DUAS.length];
  app.innerHTML = `
    <section class="hero hero-orbital">
      <div class="hero-text">
        <h1>مدارات القرآن</h1>
        <p>النص في المركز، وكل قسم مدار حول الآية: تفسيرها وكلماتها ومتشابهاتها
           وقصتها ودعاؤها وحفظها. مادة تعليمية مجانية، بلا حساب ولا إعلانات،
           وبياناتك على جهازك، وتعمل دون اتصال بعد أول تحميل.</p>
        <form class="searchbar" id="homeSearch" role="search">
          <label class="sr-only" for="homeQ" style="position:absolute;left:-9999px">ابحث في القرآن</label>
          <input id="homeQ" type="search" placeholder="ابحث بكلمة أو عبارة أو جذر أو موضوع أو قصة…" autocomplete="off">
          <button class="btn primary" type="submit">بحث</button>
        </form>
        <div class="hero-stats" aria-label="أرقام التطبيق">
          <span><b>١١٤</b> سورة</span><span><b>٦٢٣٦</b> آية حرفيًا</span>
          <span><b>١٠</b> أقسام</span><span><b>${arNum(DUA_UNIQUE)}</b> دعاءً مدمجًا</span><span><b>٦٠</b> موضوعًا</span>
        </div>
      </div>
      ${orbitalScene()}
    </section>
    <div class="home-cols">
      <article class="card ayah-day" id="ayahDay">
        <div class="spread"><h2 style="margin:0">آية اليوم</h2><span class="chip gold" id="ayahDayRef"></span></div>
        <p class="quran-text" id="ayahDayText">جارٍ التحميل…</p>
        <div class="row">
          <a class="btn small primary" href="#/read/${ds}/${da}">في المصحف</a>
          <a class="btn small" href="#/tafsir/${ds}/${da}">تفسيرها</a>
          <a class="btn small" href="#/explore?verse=${ds}:${da}">شبكة علاقاتها</a>
          <button class="btn small" id="ayahDayListen" type="button">استماع</button>
        </div>
      </article>
      <div>
        ${last ? `<div class="continue-card"><div><b>واصل من حيث توقفت</b>
          <div class="muted" id="continueRef">سورة ${arNum(last.s)}، الآية ${arNum(last.a)}</div></div>
          <a class="btn primary" href="#/read/${last.s}/${last.a}">متابعة القراءة</a></div>` : ''}
        ${due ? `<div class="continue-card"><div><b>بطاقات حفظ مستحقة اليوم</b>
          <div class="muted">${arNum(due)} بطاقة بانتظار المراجعة</div></div>
          <a class="btn gold" href="#/hifz">ابدأ الجلسة</a></div>` : ''}
        <article class="card dua-day">
          <div class="spread"><h2 style="margin:0">دعاء اليوم</h2>
            <a class="chip gold" href="#/duas">كل الأدعية</a></div>
          <p class="quran-text" id="duaDayText">جارٍ التحميل…</p>
          <p class="muted small" id="duaDayRef"></p>
        </article>
      </div>
    </div>
    <h2>أقسام مدارات القرآن العشرة</h2>
    <div class="grid grid-sections">${SECTIONS.map(([href, ico, name, desc]) =>
      `<a class="section-card" href="${href}"><span class="ico">${icon(ico)}</span>
       <b>${name}</b><span>${desc}</span></a>`).join('')}</div>
    <p class="notice">نص المصحف من Tanzil حرفيًا برخصة CC BY 3.0، وكل قسم يربط بالآية
      نفسها دون نسخة ثانية من النص. التفاصيل والحدود المعلنة في
      <a href="#/sources">المصادر والمنهجية</a>.</p>`;
  $('#homeSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('#homeQ').value.trim();
    if (q) location.hash = `#/search?q=${encodeURIComponent(q)}`;
  });
  $('#ayahDayListen').addEventListener('click', async () => { await loadQuran(); playAyah(ds, da); });
  if (await loadQuran()) {
    const el = $('#continueRef');
    if (el && last) el.textContent = `سورة ${verseRef(last.s, last.a)}`;
    const t = $('#ayahDayText'); if (t) t.innerHTML = rangeText(ds, da, da);
    const r = $('#ayahDayRef'); if (r) r.textContent = `سورة ${verseRef(ds, da)}`;
    const dt = $('#duaDayText'); if (dt) dt.innerHTML = rangeText(duaDay[0], duaDay[1], duaDay[2]);
    const dr = $('#duaDayRef');
    if (dr) dr.textContent = `${refLabel(duaDay[0], duaDay[1], duaDay[2])} · ${duaDay[4]}`;
  }
}

/* ---------- فهرس السور ---------- */
async function loadMetaExtra() {
  if (!DB.metaExtra) DB.metaExtra = await loadJSON('data/meta-extra.json');
  return DB.metaExtra;
}
async function viewSurahs() {
  setNav('surahs');
  app.innerHTML = loadingHTML;
  if (!await loadQuran()) { app.innerHTML = `<h1>المصحف</h1>` + noDataHTML('بيانات المصحف'); return; }
  const meta = await loadMetaExtra();
  const surahs = [...DB.surahMap.values()].sort((x, y) => x.n - y.n);
  let order = 'mushaf';
  app.innerHTML = `<h1>فهرس السور</h1>
    <div class="toolbar">
      <input type="search" id="surahFilter" placeholder="صفِّ باسم السورة أو رقمها…" aria-label="تصفية السور" style="flex:2;min-width:180px">
      <div class="seg" role="group" aria-label="ترتيب السور">
        <button type="button" data-order="mushaf" aria-pressed="true">ترتيب المصحف</button>
        <button type="button" data-order="revelation" aria-pressed="false" ${meta ? '' : 'disabled'}>ترتيب النزول</button>
      </div>
    </div>
    <form class="card jump-form" id="jumpForm">
      <b>تنقل سريع في المصحف</b>
      <div class="form-grid">
        <div><label for="jumpKind">الوحدة</label><select id="jumpKind">
          <option value="page">صفحة (١–٦٠٤)</option><option value="juz">جزء (١–٣٠)</option>
          <option value="hizb">حزب (١–٦٠)</option><option value="rub">ربع حزب (١–٢٤٠)</option></select></div>
        <div><label for="jumpNum">الرقم</label><input id="jumpNum" type="number" min="1" max="604" value="1" required></div>
        <button class="btn primary" type="submit">افتح</button>
      </div>
      <p class="muted small">بيانات الصفحات والأجزاء والأحزاب والأرباع وترتيب النزول من ملف بيانات Tanzil (CC BY).</p>
    </form>
    <div class="surah-list" id="surahList"></div>`;
  const render = (q = '') => {
    const nq = normalize(q);
    let list = surahs.filter((s) => !nq || normalize(s.name).includes(nq) || String(s.n) === q.trim());
    if (order === 'revelation' && meta?.revelationOrder)
      list = [...list].sort((x, y) => meta.revelationOrder[x.n - 1] - meta.revelationOrder[y.n - 1]);
    $('#surahList').innerHTML = list.length ? list.map((s) => `
      <a class="surah-item" href="#/read/${s.n}">
        <span class="surah-num">${arNum(s.n)}</span>
        <span><b>${esc(s.name)}</b>
        <span>${esc(s.revelation || '')} · ${arNum(s.ayahCount ?? DB.bySurah.get(+s.n)?.length ?? 0)} آية
        ${s.page ? `· صفحة ${arNum(s.page)}` : ''}${s.juz ? `· جزء ${arNum(s.juz)}` : ''}
        ${order === 'revelation' && meta ? `· نزلت ${arNum(meta.revelationOrder[s.n - 1])}` : ''}</span></span>
      </a>`).join('') : `<div class="empty">لا سورة تطابق «${esc(q)}»</div>`;
  };
  render();
  $('#surahFilter').addEventListener('input', (e) => render(e.target.value));
  app.querySelectorAll('[data-order]').forEach((b) => b.addEventListener('click', () => {
    order = b.dataset.order;
    app.querySelectorAll('[data-order]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    render($('#surahFilter').value);
  }));
  $('#jumpForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const kind = $('#jumpKind').value;
    const max = { page: 604, juz: 30, hizb: 60, rub: 240 }[kind];
    const n = Math.min(max, Math.max(1, +$('#jumpNum').value || 1));
    location.hash = `#/${kind}/${n}`;
  });
}

/* ---------- قراءة المصحف ---------- */
async function viewRead(s, focusA) {
  setNav('surahs');
  app.innerHTML = loadingHTML;
  if (!await loadQuran()) { app.innerHTML = `<h1>المصحف</h1>` + noDataHTML('بيانات المصحف'); return; }
  s = Math.min(114, Math.max(1, +s || 1));
  const meta = DB.surahMap.get(s) || { n: s, name: surahName(s) };
  const verses = DB.bySurah.get(s) || [];
  const basmala = null; /* البسملة مدمجة في نص الآية الأولى حرفيًا من Tanzil عدا التوبة؛ لا تُعرض مكررة */
  document.documentElement.style.setProperty('--quran-size',
    `${(1.65 * (store.data.settings.fontScale || 1)).toFixed(2)}rem`);
  app.innerHTML = `
    <div class="read-head"><h1>سورة ${esc(meta.name)}</h1>
      <p class="muted">${esc(meta.revelation || '')} · ${arNum(verses.length)} آية
      ${meta.page ? `· تبدأ صفحة ${arNum(meta.page)}` : ''}${meta.juz ? `· الجزء ${arNum(meta.juz)}` : ''}</p></div>
    <div class="toolbar">
      ${s > 1 ? `<a class="btn small" href="#/read/${s - 1}">السورة السابقة</a>` : ''}
      <a class="btn small" href="#/surahs">الفهرس</a>
      ${s < 114 ? `<a class="btn small" href="#/read/${s + 1}">السورة التالية</a>` : ''}
      <span class="spacer"></span>
      <button class="btn small" id="fontDown" type="button" aria-label="تصغير خط المصحف">أ−</button>
      <button class="btn small" id="fontUp" type="button" aria-label="تكبير خط المصحف">أ+</button>
      <button class="btn small" id="wordMode" type="button" aria-pressed="false">وضع الكلمات</button>
      <button class="btn small" id="playSurah" type="button">استماع للسورة</button>
      <label class="small muted" for="reciterSel">القارئ</label>
      <select id="reciterSel" style="width:auto;min-height:44px" aria-label="اختيار القارئ">
        ${RECITERS.map((r) => `<option value="${r.id}" ${r.id === reciter().id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}
      </select>
    </div>
    <div class="read-live" id="readLive" aria-live="off">سورة ${esc(meta.name)} · جزء ${arNum(verses[0]?.juz || 1)} · صفحة ${arNum(verses[0]?.page || 1)}</div>
    ${basmala ? `<p class="basmala" aria-hidden="true">${esc(basmala)}</p>` : ''}
    <div class="mushaf quran-text" id="mushaf">${(() => {
      /* عرض افتراضي بمقاطع: content-visibility يؤجل رسم ما خارج الشاشة */
      const chunks = [];
      for (let i = 0; i < verses.length; i += 10)
        chunks.push(`<p class="chunk">${verses.slice(i, i + 10).map((v) =>
          `<span class="ayah" role="button" tabindex="0" data-s="${v.s}" data-a="${v.a}" data-page="${v.page}" data-juz="${v.juz}" data-hizb="${v.hizb}"
             aria-label="سورة ${esc(meta.name)} الآية ${arNum(v.a)} — اضغط لأفعال الآية"><span class="ayah-text">${esc(v.t)}</span>${v.sajda ? ' <span class="sajda" title="موضع سجدة">۩</span>' : ''} <span class="end">﴿${arNum(v.a)}﴾</span></span>`
        ).join(' ')}</p>`);
      return chunks.join('');
    })()}</div>
    <p class="muted small center">اضغط أي آية: تفسير، معاني كلمات، متشابهات، استماع، علامة، ملاحظة، حفظ، نسخ مع إسناد.
      النص حرفيًا من Tanzil (CC BY 3.0).</p>
    <div class="toolbar spread">
      ${s > 1 ? `<a class="btn" href="#/read/${s - 1}">سورة ${esc(surahName(s - 1))}</a>` : '<span></span>'}
      ${s < 114 ? `<a class="btn primary" href="#/read/${s + 1}">سورة ${esc(surahName(s + 1))}</a>` : ''}
    </div>`;
  const mushaf = $('#mushaf');
  const open = (el) => openSheet(+el.dataset.s, +el.dataset.a);
  mushaf.addEventListener('click', (e) => {
    const w = e.target.closest('.word');
    if (w) { const ay = w.closest('.ayah');
      location.hash = `#/lexicon?verse=${ay.dataset.s}:${ay.dataset.a}&word=${w.dataset.w}`; return; }
    const el = e.target.closest('.ayah'); if (el) open(el);
  });
  mushaf.addEventListener('keydown', (e) => {
    const el = e.target.closest('.ayah');
    if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(el); }
  });
  const setFont = (d) => {
    const st = store.data.settings;
    st.fontScale = Math.min(1.8, Math.max(0.75, +(st.fontScale + d).toFixed(2)));
    store.save();
    document.documentElement.style.setProperty('--quran-size', `${(1.65 * st.fontScale).toFixed(2)}rem`);
  };
  $('#fontUp').addEventListener('click', () => setFont(0.1));
  $('#fontDown').addEventListener('click', () => setFont(-0.1));
  $('#reciterSel').addEventListener('change', (e) => {
    store.data.settings.reciter = e.target.value; store.save();
    toast(`القارئ: ${reciter().name}`);
  });
  $('#playSurah').addEventListener('click', () => playRange(s, 1, verses.length));
  let wordMode = false;
  $('#wordMode').addEventListener('click', (e) => {
    wordMode = !wordMode;
    e.currentTarget.setAttribute('aria-pressed', String(wordMode));
    mushaf.querySelectorAll('.ayah').forEach((el) => {
      const v = ayahOf(+el.dataset.s, +el.dataset.a);
      const t = el.querySelector('.ayah-text');
      if (!v || !t) return;
      t.innerHTML = wordMode
        ? v.t.split(/\s+/).map((w, i) =>
            `<span class="word" data-w="${i + 1}" role="button" tabindex="0" aria-label="كلمة ${esc(w)} — بطاقتها في المعجم">${esc(w)}</span>`).join(' ')
        : esc(v.t);
    });
    toast(wordMode ? 'وضع الكلمات: اضغط أي كلمة لبطاقتها' : 'وضع الآيات');
  });
  /* ترويسة حية: سورة/جزء/صفحة/حزب الآية الظاهرة أثناء التمرير */
  const live = $('#readLive');
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting && live) {
      const d = en.target.dataset;
      live.textContent = `سورة ${meta.name} · الآية ${arNum(d.a)} · جزء ${arNum(d.juz)} · حزب ${arNum(d.hizb)} · صفحة ${arNum(d.page)}`;
      break;
    }
  }, { rootMargin: '-70px 0px -70% 0px' });
  mushaf.querySelectorAll('.ayah').forEach((el) => io.observe(el));
  if (focusA) {
    store.data.last = { s, a: +focusA, ts: Date.now() }; store.save();
    const el = mushaf.querySelector(`.ayah[data-a="${focusA}"]`);
    if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('playing');
      setTimeout(() => el.classList.remove('playing'), 2600); }
  }
}


/* عرض وحدة مصحف: صفحة ٦٠٤ / جزء / حزب / ربع حزب — الآيات بترتيب المصحف */
async function viewUnit(kind, n) {
  setNav('surahs');
  app.innerHTML = loadingHTML;
  if (!await loadQuran()) { app.innerHTML = noDataHTML('بيانات المصحف'); return; }
  const meta = await loadMetaExtra();
  const max = { page: 604, juz: 30, hizb: 60, rub: 240 }[kind] || 604;
  n = Math.min(max, Math.max(1, +n || 1));
  let verses = [], title = '';
  if (kind === 'rub') {
    const starts = meta?.quarters || [];
    const [ss, sa] = starts[n - 1] || [1, 1];
    const [es, ea] = starts[n] || [115, 1];
    verses = DB.quran.ayahs.filter((v) =>
      (v.s > ss || (v.s === ss && v.a >= sa)) && (v.s < es || (v.s === es && v.a < ea)));
    title = `ربع الحزب ${arNum(n)}`;
  } else {
    verses = DB.quran.ayahs.filter((v) => v[kind] === n);
    title = { page: `صفحة المصحف ${arNum(n)}`, juz: `الجزء ${arNum(n)}`, hizb: `الحزب ${arNum(n)}` }[kind];
  }
  const first = verses[0], lastV = verses[verses.length - 1];
  app.innerHTML = `<div class="read-head"><h1>${title}</h1>
      <p class="muted">${first ? `من سورة ${esc(verseRef(first.s, first.a))} إلى سورة ${esc(verseRef(lastV.s, lastV.a))} · ${arNum(verses.length)} آية` : ''}</p></div>
    <div class="toolbar spread">
      ${n > 1 ? `<a class="btn small" href="#/${kind}/${n - 1}">السابق</a>` : '<span></span>'}
      <a class="btn small" href="#/surahs">الفهرس</a>
      ${n < max ? `<a class="btn small" href="#/${kind}/${n + 1}">التالي</a>` : '<span></span>'}
    </div>
    <div class="mushaf quran-text" id="mushaf">${verses.map((v) =>
      `<span class="ayah" role="button" tabindex="0" data-s="${v.s}" data-a="${v.a}"
        aria-label="سورة ${esc(verseRef(v.s, v.a))} — اضغط لأفعال الآية">${esc(v.t)}${v.sajda ? ' <span class="sajda" title="موضع سجدة">۩</span>' : ''} <span class="end">﴿${arNum(v.a)}﴾</span></span>`).join(' ')}</div>
    <p class="muted small center">اضغط أي آية لأفعالها. النص حرفيًا من Tanzil، والتقسيم من ملف بياناته.</p>`;
  $('#mushaf').addEventListener('click', (e) => {
    const el = e.target.closest('.ayah'); if (el) openSheet(+el.dataset.s, +el.dataset.a);
  });
}

/* ---------- التفسير ---------- */
async function viewTafsir(s, a, slug, params) {
  setNav('surahs');
  app.innerHTML = loadingHTML;
  if (!await loadQuran()) { app.innerHTML = `<h1>التفسير</h1>` + noDataHTML('بيانات المصحف'); return; }
  s = Math.min(114, Math.max(1, +s || 1));
  const count = DB.bySurah.get(s)?.length || 1;
  a = Math.min(count, Math.max(1, +a || 1));
  const compare = params?.get('compare') === '1';
  const tq = params?.get('q') || '';
  let list = await loadTafsirs(slug, s);
  if (compare) { // تحميل التفسيرين معًا للمقارنة فقط عند طلبها
    await loadTafsirs(TAFSIR_SLUGS.find((x) => x !== slug) || slug, s);
    list = TAFSIR_SLUGS.map((x) => DB.tafsirs.get(`${x}:${s}`) || { slug: x, name: TAFSIR_LABELS[x], map: null });
  }
  const active = list.find((t) => t.slug === slug && t.map) || list.find((t) => t.map) || list[0];
  const text = active?.map ? tafsirText(active, s, a) : null;
  const MUFASSIR = {
    'ar-tafsir-al-baghawi': 'الحسين بن مسعود البغوي (ت ٥١٦هـ) — «معالم التنزيل»: تفسير متوسط يجمع المأثور واللغة والقراءات باختصار.',
    'ar-tafsir-ibn-kathir': 'إسماعيل بن عمر بن كثير (ت ٧٧٤هـ) — «تفسير القرآن العظيم»: تفسير موسع بالمأثور يفسر القرآن بالقرآن والسنة وأقوال السلف.',
  };
  let searchHTML = '';
  if (tq && active?.map) {
    const nq = normalize(tq); const hits = [];
    for (const [k, v] of Object.entries(active.map)) {
      const t = typeof v === 'string' ? v : v?.text || '';
      if (normalize(t).includes(nq)) hits.push([k, t]);
      if (hits.length >= 30) break;
    }
    searchHTML = `<h2>نتائج البحث في ${esc(active.name)} عن «${esc(tq)}» (${arNum(hits.length)})</h2>` +
      (hits.length ? hits.map(([k, t]) => { const [hs, ha] = k.split(':').map(Number);
        return `<a class="result" href="#/tafsir/${hs}/${ha}"><span class="ref">سورة ${esc(verseRef(hs, ha))}</span>
          <span style="display:block">${esc(t.slice(0, 240))}…</span></a>`; }).join('')
        : `<div class="empty">لا نتيجة في تفسير هذه السورة؛ جرّب كلمة أخرى أو سورة أخرى.</div>`);
  }
  const prev = a > 1 ? `#/tafsir/${s}/${a - 1}` : (s > 1 ? `#/tafsir/${s - 1}/${DB.bySurah.get(s - 1)?.length || 1}` : null);
  const next = a < count ? `#/tafsir/${s}/${a + 1}` : (s < 114 ? `#/tafsir/${s + 1}/1` : null);
  app.innerHTML = `
    <h1>التفسير</h1>
    <div class="sticky-ayah"><div class="spread"><b>سورة ${esc(verseRef(s, a))}</b>
      <a class="btn small" href="#/read/${s}/${a}">في المصحف</a></div>
      <p class="quran-text" style="margin:.4rem 0 0">${esc(ayahOf(s, a)?.t || '')}</p></div>
    ${list.length ? `<div class="tabs" role="tablist" aria-label="المفسرون">${list.map((t) =>
      `<button class="tab" role="tab" aria-selected="${t === active}" data-slug="${esc(t.slug)}">${esc(t.name)}</button>`).join('')}</div>
    <article class="card"><h2 style="margin-top:0">${esc(active.name)}</h2>
      ${text ? `<p class="tafsir-text">${esc(text)}</p>`
             : `<div class="empty">لا شرح لهذه الآية في هذا التفسير ضمن البيانات الواصلة — فجوة معلنة لا صامتة.</div>`}
      <p class="muted small">المصدر: spa5k/tafsir_api (ملاحظة حقوق نصوص التفاسير في
        <a href="#/sources">المصادر والمنهجية</a>). تنبيه تغطية: نص المقطع في البغوي وابن كثير
        مكرر على آيات متتالية من المصدر (نصوص متميزة ٢٬١٧١ و١٬٩١١)، فالتغطية تعني وجود نص
        لا شرحًا خاصًا بكل آية. الجلالين مستبعد من الشحن (فجواته ٣٫٦٢٪ فوق حد القبول ٠٫٥٪) وبياناته محفوظة في المشروع.</p>
    </article>
    ${compare ? `<div class="compare-grid">${list.map((t) => `<article class="card">
        <h3 style="margin-top:0">${esc(t.name)}</h3>
        <p class="muted small">${esc(MUFASSIR[t.slug] || '')}</p>
        ${t.map && tafsirText(t, s, a) ? `<p class="tafsir-text">${esc(tafsirText(t, s, a))}</p>`
          : `<div class="empty">لا شرح لهذه الآية في هذا التفسير — فجوة معلنة.</div>`}</article>`).join('')}</div>` : ''}
    <div class="card"><h3 style="margin-top:0">المفسرون العاملون</h3>
      ${list.map((t) => `<p><b>${esc(t.name)}</b> — ${esc(MUFASSIR[t.slug] || '')}</p>`).join('')}
      <p class="muted small">تفسير ثالث ميسّر غير متاح بعد: الجلالين مستبعد لفجواته ٣٫٦٢٪ فوق حد القبول،
        ولا مصدر تفسير ميسّر مرخّص موثق عندنا حتى الآن — غياب معلن لا مخفي.</p>
      <div class="row">
        <a class="btn small" href="#/tafsir/${s}/${a}${compare ? '' : '?compare=1'}">${compare ? 'إنهاء المقارنة' : 'مقارنة التفسيرين جنبًا إلى جنب'}</a>
        <button class="btn small" id="tafsirCopy" type="button">نسخ المقطع مع إسناده</button>
      </div>
      <form class="searchbar" id="tafsirSearch" role="search" style="margin-top:.8rem">
        <input id="tafsirQ" type="search" value="${esc(tq)}" placeholder="ابحث داخل ${esc(active.name)} في هذه السورة…" aria-label="بحث داخل التفسير">
        <button class="btn" type="submit">بحث</button></form>
    </div>
    ${searchHTML}` : noDataHTML('بيانات التفسير')}
    <div class="toolbar spread">
      ${prev ? `<a class="btn" href="${prev}">الآية السابقة</a>` : '<span></span>'}
      <button class="btn" id="tafsirListen" type="button">استماع للآية</button>
      ${next ? `<a class="btn primary" href="${next}">الآية التالية</a>` : ''}
    </div>`;
  app.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () =>
    viewTafsir(s, a, b.dataset.slug)));
  $('#tafsirListen')?.addEventListener('click', () => playAyah(s, a));
  $('#tafsirCopy')?.addEventListener('click', () => {
    const t = `${active.name} — سورة ${verseRef(s, a)}:\n${text || ''}`;
    navigator.clipboard?.writeText(t).then(() => toast('نُسخ المقطع مع إسناده'))
      .catch(() => toast('تعذّر النسخ في هذا المتصفح'));
  });
  $('#tafsirSearch')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('#tafsirQ').value.trim();
    location.hash = `#/tafsir/${s}/${a}${v ? '?q=' + encodeURIComponent(v) : ''}`;
  });
}

/* ---------- المعجم ---------- */
function highlightWord(s, a, wIdx, form) {
  const v = ayahOf(s, a); if (!v) return '';
  const words = (v.t || '').split(/\s+/);
  const target = wIdx > 0 ? wIdx - 1 : words.findIndex((x) => normalize(x) === normalize(form || ''));
  return words.map((x, i) => i === target ? `<mark>${esc(x)}</mark>` : esc(x)).join(' ');
}
async function viewLexicon(params) {
  setNav('lexicon');
  app.innerHTML = loadingHTML;
  await loadQuran();
  const words = await loadWords();
  const verseParam = params.get('verse');
  const q = params.get('q') || '';
  let body = '';
  if (!words) body = noDataHTML('بيانات المعجم والصرف');
  else if (verseParam) {
    const [s, a] = verseParam.split(':').map(Number);
    const list = words.byVerse.get(key(s, a)) || [];
    const meanings = await loadMeanings();
    const mRows = meanings?.ayahs?.[key(s, a)] || [];
    const meaningFor = (form) => {
      const nf = normalize(form);
      const hit = mRows.find(([t]) => { const nt = normalize(t);
        return nt === nf || nt.split(' ').includes(nf); });
      return hit ? hit[1] : '';
    };
    body = `<h2>كلمات سورة ${esc(verseRef(s, a))}</h2>
      <p class="quran-text card">${esc(ayahOf(s, a)?.t || '')}</p>
      ${list.length ? `<table class="word-table"><thead><tr><th>الكلمة</th><th>الجذر</th><th>الأصل</th><th>الصرف</th><th>معنى مختصر</th></tr></thead>
        <tbody>${list.map((w) => `<tr><td class="w">${esc(w.form)}</td>
          <td>${w.root ? `<a href="#/lexicon?q=${encodeURIComponent(w.root)}">${esc(w.root)}</a>` : '—'}</td>
          <td>${esc(w.lemma || '—')}</td><td>${esc(POS_AR[w.posTag] || w.posTag || '—')}</td><td>${esc(meaningFor(w.form) || '—')}</td></tr>`).join('')}
        </tbody></table>`
      : `<div class="empty">لا تحليل صرفي واصل لهذه الآية بعد — تغطية المعجم تُعلن برقمها في المنهجية.</div>`}
      ${mRows.length ? `<h2>معاني الكلمات الغريبة في الآية</h2>
        ${mRows.map(([t, m, b]) => `<div class="card-item"><div><b>${esc(t)}</b>
          <div>${esc(m)}</div>
          <div class="muted small">${esc(meanings.books[b]?.name || '')}${meanings.books[b]?.author ? ` — ${esc(meanings.books[b].author)}` : ''}</div></div></div>`).join('')}`
        : `<div class="empty">لا كلمات غريبة مشروحة لهذه الآية في مصدر المعاني — فجوة معلنة (التغطية ٤٬٧٧٥ من ٦٬٢٣٦ آية).</div>`}
      <p class="muted small">الصرف والجذور من Quranic Arabic Corpus بشروط ترويسته، والمعاني من
        غريب القرآن عبر <a href="https://quranpedia.net" target="_blank" rel="noopener">الموسوعة القرآنية (Quranpedia)</a>
        — انظر <a href="#/sources">المصادر</a>.</p>`;
  } else if (q) {
    const nq = normalize(q).replace(/\s/g, '');
    const exact = words.rootNorm.get(nq);
    const partial = [...words.roots.values()]
      .filter((r) => r !== exact && normalize(r.root).replace(/\s/g, '').includes(nq))
      .sort((x, y) => y.count - x.count).slice(0, 30);
    const formHits = (words.formIndex.get(normalize(q)) || []).slice(0, 60);
    if (exact) {
      const shown = exact.positions.slice(0, 50);
      body += `<div class="card center"><div class="root-big">${esc(exact.root)}</div>
        <p>ورد جذر «${esc(exact.root)}» في <b>${arNum(exact.count)}</b> موضعًا
        <span class="muted small">(العدّ بالموضع لا بالصورة، من بيانات QAC)</span></p></div>
        ${(() => { const forms = new Map();
            for (const w of words.wordList) if (w.root === exact.root) {
              const k2 = w.lemma || w.form;
              if (!forms.has(k2)) forms.set(k2, { lemma: k2, count: 0, pos: POS_AR[w.posTag] || '' });
              forms.get(k2).count++;
            }
            const list = [...forms.values()].sort((x, y) => y.count - x.count).slice(0, 40);
            return `<h2>مشتقات الجذر وأصوله (${arNum(forms.size)})</h2>
              <div class="deriv-grid">${list.map((f) =>
                `<a class="deriv" href="#/lexicon?q=${encodeURIComponent(f.lemma)}">
                   <b>${esc(f.lemma)}</b><span>${esc(f.pos)} · ${arNum(f.count)} موضعًا</span></a>`).join('')}</div>
              <p class="muted small">تجميع المشتقات من أصول QAC نفسها وقت التشغيل؛ اضغط أي أصل لمواضع صورته.</p>`;
          })()}
        <h2>مواضع الورود${exact.positions.length > shown.length ? ` (أول ${arNum(shown.length)} من ${arNum(exact.positions.length)})` : ''}</h2>
        ${shown.map((p) => `<a class="result" href="#/read/${p.s}/${p.a}">
          <span class="ref">سورة ${esc(verseRef(p.s, p.a))}</span>
          <span class="snippet">${highlightWord(p.s, p.a, p.w)}</span></a>`).join('')}`;
    }
    if (formHits.length) {
      body += `<h2>مواضع صورة «${esc(q)}» (${arNum(formHits.length)}${formHits.length >= 60 ? '+' : ''})</h2>` +
        formHits.map((w) => `<a class="result" href="#/read/${w.s}/${w.a}">
          <span class="ref">سورة ${esc(verseRef(w.s, w.a))}${w.root ? ` · جذر ${esc(w.root)}` : ''}</span>
          <span class="snippet">${highlightWord(w.s, w.a, w.w, w.form)}</span></a>`).join('');
    }
    if (partial.length) {
      body += `<h2>جذور قريبة</h2><div class="row">${partial.map((r) =>
        `<a class="chip gold" href="#/lexicon?q=${encodeURIComponent(r.root)}" style="padding:.45rem .9rem">${esc(r.root)} · ${arNum(r.count)}</a>`).join('')}</div>`;
    }
    if (!exact && !formHits.length && !partial.length)
      body += `<div class="empty">لا جذر ولا صورة كلمة تطابق «${esc(q)}». جرّب الجذر مجردًا مثل: كتب، رحم، علم.</div>`;
  } else {
    const top = [...words.roots.values()].sort((x, y) => y.count - x.count).slice(0, 24);
    const letter = params.get('letter') || '';
    const alpha = letter ? [...words.roots.values()]
      .filter((r) => normalize(r.root).startsWith(normalize(letter)))
      .sort((x, y) => x.root.localeCompare(y.root, 'ar')).slice(0, 120) : [];
    body = `<h2>تصفح الجذور أبجديًا</h2>
      <div class="row">${'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'.split('').map((ch) =>
        `<a class="chip ${ch === letter ? 'gold' : ''}" style="padding:.45rem .8rem" href="#/lexicon?letter=${encodeURIComponent(ch)}">${ch}</a>`).join('')}</div>
      ${letter ? `<h3>جذور تبدأ بـ«${esc(letter)}» (${arNum(alpha.length)}${alpha.length >= 120 ? '+' : ''})</h3>
        <div class="row">${alpha.map((r) =>
          `<a class="chip gold" style="padding:.45rem .9rem" href="#/lexicon?q=${encodeURIComponent(r.root)}">${esc(r.root)} · ${arNum(r.count)}</a>`).join('') || '<span class="muted">لا جذور بهذا الحرف في البيانات.</span>'}</div>` : ''}
      <h2>بحث بالمعنى</h2>
      <form class="searchbar" id="meaningSearch" role="search">
        <input id="meaningQ" type="search" placeholder="كلمة من شرح الغريب… مثل: رحمة" aria-label="بحث بالمعنى">
        <button class="btn" type="submit">بحث بالمعنى</button></form>
      <div id="meaningResults"><p class="muted small">يبحث في شروح الكلمات الغريبة (Quranpedia، تغطية ٤٬٧٧٥ آية) — نتائج تقريبية معلنة،
        ومعنى لكل كلمة غير متاح: لا مصدر مرخّص موثق عندنا حتى الآن.</p></div>
      <h2>أكثر الجذور ورودًا</h2><div class="row">${top.map((r) =>
      `<a class="chip gold" href="#/lexicon?q=${encodeURIComponent(r.root)}" style="padding:.45rem .9rem">${esc(r.root)} · ${arNum(r.count)}</a>`).join('')}</div>
      <p class="muted">ابحث بجذر (ك ت ب) أو بصورة كلمة كما وردت، وسترى كل المواضع مع تظليل الكلمة.</p>`;
  }
  app.innerHTML = `<h1>معجم القرآن</h1>
    <form class="searchbar" id="lexSearch" role="search">
      <input id="lexQ" type="search" value="${esc(q)}" placeholder="جذر أو كلمة… مثل: رحم" aria-label="بحث المعجم">
      <button class="btn primary" type="submit">بحث</button></form>${body}`;
  $('#lexSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('#lexQ').value.trim();
    if (v) location.hash = `#/lexicon?q=${encodeURIComponent(v)}`;
  });
  $('#meaningSearch')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = normalize($('#meaningQ').value.trim());
    const out = $('#meaningResults');
    if (!v) return;
    out.innerHTML = loadingHTML;
    const meanings = await loadMeanings();
    const hits = [];
    if (meanings?.ayahs) for (const [k, rows] of Object.entries(meanings.ayahs))
      for (const [t, m] of rows) if (normalize(m).includes(v) || normalize(t).includes(v)) {
        hits.push([k, t, m]); if (hits.length >= 40) break;
      }
    out.innerHTML = hits.length ? hits.map(([k, t, m]) => { const [hs, ha] = k.split(':').map(Number);
        return `<a class="result" href="#/lexicon?verse=${k}"><span class="ref">سورة ${esc(verseRef(hs, ha))} · ${esc(t)}</span>
          <span style="display:block">${esc(m)}</span></a>`; }).join('')
      : `<div class="empty">لا شرح غريب يطابق بحثك في المصدر المتاح.</div>`;
  });
  const wordParam = +params.get('word') || 0;
  if (wordParam) {
    const rows = app.querySelectorAll('.word-table tbody tr');
    const row = rows[wordParam - 1];
    if (row) { row.classList.add('word-hit'); row.scrollIntoView({ block: 'center' }); }
  }
}

/* ---------- المتشابهات ---------- */
function groupHTML(g, idx) {
  const verses = g.verses.map((k) => { const [s, a] = k.split(':').map(Number); return { s, a, k, v: ayahOf(s, a) }; })
    .filter((x) => x.v);
  if (verses.length < 2) return '';
  /* إبراز الفروق من مديات diffs المدققة في البيانات (tokens مطبَّعة)، لا إعادة حساب */
  const marked = (k) => {
    const toks = g.tokens?.[k] || [];
    const ranges = (k === g.reference ? g.diffsRef?.[k] : g.diffs?.[k]) || [];
    const inDiff = (i) => ranges.some(([x, y]) => i >= x && i < y);
    return toks.map((t, i) => inDiff(i) ? `<mark>${esc(t)}</mark>` : esc(t)).join(' ');
  };
  const diffList = verses.filter(({ k }) => k !== g.reference).map(({ s, a, k }) => {
    const toks = g.tokens?.[k] || [];
    const words = (g.diffs?.[k] || []).flatMap(([x, y]) => toks.slice(x, y));
    return `<p class="diff-note">فرق ${esc(verseRef(s, a))} عن ${esc(verseRef(...g.reference.split(':').map(Number)))}:
      ${words.length ? `فيها زيادة/إبدال: <b>${esc(words.join('، '))}</b>` : 'الألفاظ نفسها والفرق في الترتيب أو الضبط'}</p>`;
  }).join('');
  return `<article class="card" id="muta-${idx}">
    <div class="spread"><b>مجموعة ${arNum(idx + 1)}${g.type ? ` · ${esc(g.type)}` : ''}</b>
    ${g.score != null ? `<span class="chip">درجة التشابه ${esc(String(g.score))}</span>` : ''}</div>
    ${g.shared ? `<p class="muted small">العبارة المشتركة: «${esc(g.shared)}»</p>` : ''}
    ${verses.map(({ s, a, k }) => `<p style="margin:.7rem 0">
      <a class="ref" href="#/read/${s}/${a}" style="color:var(--gold-text);font-weight:700">سورة ${esc(verseRef(s, a))}</a>
      <span class="quran-text" style="display:block">${marked(k)}</span></p>`).join('')}
    ${diffList}
    ${g.rule ? `<p class="notice"><b>قاعدة تمييز (مادة تعليمية من إعدادنا):</b> ${esc(g.rule)}</p>` : ''}
  </article>`;
}
async function viewMutashabihat(params) {
  setNav('mutashabihat');
  app.innerHTML = loadingHTML;
  await loadQuran();
  const groups = await loadMuta();
  const verse = params.get('verse');
  const q = params.get('q') || '';
  if (params.get('train') && groups?.length) { viewMutaTrain(groups); return; }
  let list = groups || [];
  let heading = 'مجموعات المتشابهات';
  if (verse) { list = list.filter((g) => g.verses.includes(verse)); heading = `متشابهات ${verse}`; }
  if (q) {
    const nq = normalize(q);
    list = list.filter((g) => g.verses.some((k) => {
      const [s, a] = k.split(':').map(Number);
      return normalize(ayahOf(s, a)?.simple || ayahOf(s, a)?.t || '').includes(nq);
    }));
    heading = `مجموعات فيها «${q}»`;
  }
  list = [...list].sort((x, y) => (y.score || 0) - (x.score || 0)); // الأقوى تشابهًا أولًا، الضعيفة لا تتصدر
  const shown = list.slice(0, 40);
  app.innerHTML = `<h1>المتشابهات</h1>
    <p class="muted">آيات متقاربة الألفاظ جنبًا إلى جنب، والفروق مبرزة لونًا ونصًا حتى لا يُعتمد على اللون وحده.
      تنبيه منهج: المجموعات مكونات متصلة، فقد يكون زوج داخل مجموعة ضعيف التشابه والرابط عبر وسيط
      (٣٠١ زوج بدرجة أقل من ٠٫٤٥، و١٦ مجموعة عبارتها المشتركة أقصر من ٤ كلمات) — معلن لا مخفي.</p>
    <p><a class="btn gold" href="#/mutashabihat?train=1">تدريب: أي موضع هذا؟</a></p>
    <form class="searchbar" id="mutaSearch" role="search">
      <input id="mutaQ" type="search" value="${esc(q)}" placeholder="ابحث بكلمة أو عبارة في المجموعات…" aria-label="بحث المتشابهات">
      <button class="btn primary" type="submit">بحث</button></form>
    ${!groups ? noDataHTML('بيانات المتشابهات')
      : `<h2>${esc(heading)} (${arNum(list.length)})</h2>` +
        (shown.length ? shown.map(groupHTML).join('') +
          (list.length > shown.length ? `<p class="muted center">عُرضت أول ${arNum(shown.length)} مجموعة؛ ضيّق البحث لتصل لبقيتها.</p>` : '')
          : `<div class="empty">لا مجموعة مطابقة${verse ? ' لهذه الآية' : ''} في البيانات الواصلة.</div>`)}`;
  $('#mutaSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('#mutaQ').value.trim();
    location.hash = v ? `#/mutashabihat?q=${encodeURIComponent(v)}` : '#/mutashabihat';
  });
}


/* تدريب المتشابهات: مقطع مخفي السورة وبدائل من مجموعته نفسها */
function viewMutaTrain(groups) {
  setNav('mutashabihat');
  const strong = groups.filter((g) => (g.score || 0) >= 0.6 && g.verses.length >= 2);
  let score = 0, total = 0;
  const round = () => {
    const g = strong[Math.floor(Math.random() * strong.length)];
    const answer = g.verses[Math.floor(Math.random() * g.verses.length)];
    const [as, aa] = answer.split(':').map(Number);
    const opts = [...new Set([answer, ...g.verses.filter((v) => v !== answer)])].slice(0, 4)
      .sort(() => Math.random() - 0.5);
    app.innerHTML = `<h1>تدريب المتشابهات: أي موضع هذا؟</h1>
      <p class="muted">النتيجة: ${arNum(score)} من ${arNum(total)} · المجموعات القوية فقط (تشابه ≥ ٠٫٦٠)</p>
      <div class="review-card"><p class="quran-text">${esc(snippet(as, aa, 400))}</p>
      <div class="rate-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">
        ${opts.map((o) => { const [os, oa] = o.split(':').map(Number);
          return `<button class="rate" type="button" data-opt="${o}"><b>سورة ${esc(verseRef(os, oa))}</b></button>`; }).join('')}
      </div><div id="trainFeedback"></div></div>
      <p class="center"><a class="btn small" href="#/mutashabihat">عودة للمجموعات</a></p>`;
    app.querySelectorAll('[data-opt]').forEach((b) => b.addEventListener('click', () => {
      total++;
      const ok = b.dataset.opt === answer;
      if (ok) score++;
      $('#trainFeedback').innerHTML = `<p class="notice">${ok ? 'أحسنت — هو الموضع الصحيح.' :
        `ليس هذا؛ الصواب سورة ${esc(verseRef(as, aa))}.`} ${g.rule ? esc(g.rule) : ''}</p>
        <div class="row"><button class="btn primary" id="trainNext" type="button">موضع آخر</button>
        <a class="btn" href="#/read/${as}/${aa}">اقرأه في سياقه</a>
        <button class="btn" id="trainHifz" type="button">أضف الآية للحفظ</button></div>`;
      $('#trainNext').addEventListener('click', round);
      $('#trainHifz').addEventListener('click', () => addCard(as, aa, aa));
      app.querySelectorAll('[data-opt]').forEach((x) => { x.disabled = true; });
    }));
  };
  round();
}

/* ---------- البحث الموحد ---------- */
async function viewSearch(params) {
  setNav('search');
  const q = params.get('q') || '';
  app.innerHTML = `<h1>البحث الموحد</h1>
    <form class="searchbar" id="uniSearch" role="search">
      <input id="uniQ" type="search" value="${esc(q)}" placeholder="كلمة أو عبارة أو جذر أو سورة أو 2:255…"
        aria-label="البحث الموحد" autocomplete="off">
      <button class="btn primary" type="submit">بحث</button></form>
    <div id="searchResults">${q ? loadingHTML : `<p class="muted">بحث مطبَّع: يعمل دون تشكيل وبهمزات مختلفة (ا/إ/أ/آ) وبالتاء المربوطة والهاء.
      النتائج مصنفة: سور، آيات، جذور، موضوعات، قصص، أدعية، دروس تجويد، قراء ورواة وفروق قراءات.</p>`}</div>`;
  $('#uniSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('#uniQ').value.trim();
    if (v) location.hash = `#/search?q=${encodeURIComponent(v)}`;
  });
  if (!q) return;
  const t0 = performance.now();
  /* البارد: المصحف والفهرس بالتوازي، وفهرس الجذور (ملف QAC الثقيل) لا يحبس
     النتائج — يُلحق بقسمه عند وصوله. */
  const [, idx] = await Promise.all([loadQuran(), loadSearchIdx()]);
  const wordsPromise = loadWords();
  const out = $('#searchResults');
  if (!DB.quran) { out.innerHTML = noDataHTML('بيانات المصحف'); return; }
  const nq = normalize(q);
  const refMatch = q.trim().match(/^(\d{1,3})\s*[:：]\s*(\d{1,3})$/);
  let html = '';
  if (refMatch && ayahOf(+refMatch[1], +refMatch[2])) {
    const [s, a] = [+refMatch[1], +refMatch[2]];
    html += `<h2>موضع مباشر</h2><a class="result" href="#/read/${s}/${a}">
      <span class="ref">سورة ${esc(verseRef(s, a))}</span>
      <span class="snippet">${esc(snippet(s, a))}</span></a>`;
  }
  const surahHits = [...DB.surahMap.values()].filter((s) => normalize(s.name).includes(nq));
  if (surahHits.length) html += `<h2>سور (${arNum(surahHits.length)})</h2>` + surahHits.map((s) =>
    `<a class="result" href="#/read/${s.n}"><span class="ref">سورة ${arNum(s.n)}</span>
     <span class="snippet">${esc(s.name)}</span></a>`).join('');
  const ayahHits = [];
  for (const v of DB.quran.ayahs) {
    const text = idx?.texts.get(key(v.s, v.a)) ?? normalize(v.simple || v.t || '');
    if (text.includes(nq)) ayahHits.push(v);
    if (ayahHits.length >= 200) break;
  }
  if (ayahHits.length) html += `<h2>آيات (${arNum(ayahHits.length)}${ayahHits.length >= 200 ? '+' : ''})</h2>` +
    ayahHits.slice(0, 50).map((v) => `<a class="result" href="#/read/${v.s}/${v.a}">
      <span class="ref">سورة ${esc(verseRef(v.s, v.a))}</span>
      <span class="snippet">${esc(snippet(v.s, v.a))}</span></a>`).join('') +
    (ayahHits.length > 50 ? `<p class="muted center">عُرضت أول ٥٠ آية؛ أضف كلمة لتضييق النتائج.</p>` : '');
  html += `<div id="rootHits"></div>`;
  const topicHits = TOPICS.filter((t) => normalize(t[1] + ' ' + t[3]).includes(nq));
  if (topicHits.length) html += `<h2>موضوعات (${arNum(topicHits.length)})</h2>` + topicHits.map((t) =>
    `<a class="result" href="#/explore?topic=${t[0]}"><span class="ref">${esc(t[2])}</span>
     <span style="display:block"><b>${esc(t[1])}</b> — ${esc(t[3])}</span></a>`).join('');
  const storyHits = STORIES.filter((st) => normalize(st[1] + ' ' + st[3]).includes(nq));
  if (storyHits.length) html += `<h2>قصص (${arNum(storyHits.length)})</h2>` + storyHits.map((st) =>
    `<a class="result" href="#/stories/${st[0]}"><span class="ref">قصة</span>
     <span style="display:block"><b>${esc(st[1])}</b></span></a>`).join('');
  const duaHits = DUAS.filter((d) => normalize(d[4] + ' ' + d[5]).includes(nq) ||
    normalize(ayahOf(d[0], d[1])?.simple || '').includes(nq)).slice(0, 20);
  if (duaHits.length) html += `<h2>أدعية (${arNum(duaHits.length)})</h2>` + duaHits.map((d) =>
    `<a class="result" href="#/duas?cat=${d[3]}"><span class="ref">${esc(refLabel(d[0], d[1], d[2]))}</span>
     <span class="snippet">${esc(snippet(d[0], d[1], 160))}</span></a>`).join('');
  const lessonHits = TAJWEED.filter((l) => normalize(l[1] + ' ' + l[2]).includes(nq));
  if (lessonHits.length) html += `<h2>دروس تجويد (${arNum(lessonHits.length)})</h2>` + lessonHits.map((l) =>
    `<a class="result" href="#/tajweed/${l[0]}"><span class="ref">تجويد</span>
     <span style="display:block"><b>${esc(l[1])}</b> — ${esc(l[2])}</span></a>`).join('');
  const readerHits = QIRAAT_READERS.filter(([name, narrators, city, , def]) =>
    normalize(name + ' ' + narrators + ' ' + city + ' ' + def).includes(nq));
  if (readerHits.length) html += `<h2>قراء ورواة (${arNum(readerHits.length)})</h2>` + readerHits.map(([name, narrators, city, death, def]) =>
    `<a class="result" href="#/qiraat?q=${encodeURIComponent(q)}"><span class="ref">قراءات</span>
     <span style="display:block"><b>${esc(name)}</b> — راوياه: ${esc(narrators)} · ${esc(city)} · توفي ${esc(death)}<br>${esc(def)}</span></a>`).join('');
  const qiraatHits = QIRAAT_VARIANTS.filter((v) => normalize(v[2] + ' ' + v[6]).includes(nq)).slice(0, 20);
  if (qiraatHits.length) html += `<h2>فروق قراءات (${arNum(qiraatHits.length)})</h2>` + qiraatHits.map((v) =>
    `<a class="result" href="#/qiraat?verse=${v[0]}:${v[1]}"><span class="ref">سورة ${esc(verseRef(v[0], v[1]))} · ${esc(v[2])}</span>
     <span style="display:block">${esc(v[6])}</span></a>`).join('');
  const ms = Math.max(1, Math.round(performance.now() - t0));
  out.innerHTML = (html || `<div class="empty">لا نتائج لـ«${esc(q)}». جرّب كلمة واحدة دون تشكيل.</div>`) +
    `<p class="muted small">بحث محلي على جهازك في ${arNum(ms)} مللي ثانية${idx ? ' بفهرس البحث المطبَّع' : ' (فهرس البحث لم يصل بعد؛ بُني التطبيع محليًا من النص الإملائي)'}، وقسم الجذور يُلحق عند اكتمال فهرس الصرف دون حبس النتائج.</p>`;
  wordsPromise.then((words) => {
    const slot = $('#rootHits'); if (!words || !slot) return;
    const rootHits = [...words.roots.values()]
      .filter((r) => normalize(r.root).replace(/\s/g, '') === nq.replace(/\s/g, '') ||
                     normalize(r.root).includes(nq))
      .sort((x, y) => y.count - x.count).slice(0, 20);
    if (rootHits.length) slot.innerHTML = `<h2>جذور (${arNum(rootHits.length)})</h2><div class="row">` +
      rootHits.map((r) => `<a class="chip gold" href="#/lexicon?q=${encodeURIComponent(r.root)}"
        style="padding:.45rem .9rem">${esc(r.root)} · ${arNum(r.count)} موضعًا</a>`).join('') + `</div>`;
  }).catch(() => {});
}

/* ---------- الحفظ FSRS (ts-fsrs 6.0.1 فعليًا، لا إعادة تنفيذ) ---------- */
function scheduler() {
  return fsrs(generatorParameters({
    request_retention: store.data.settings.retention || 0.9, enable_fuzz: false,
  }));
}
function reviveCard(c) {
  const f = { ...c.fsrs };
  f.due = new Date(f.due);
  if (f.last_review) f.last_review = new Date(f.last_review);
  return f;
}
function addCard(s, from, to) {
  const dup = store.data.cards.some((c) => c.s === s && c.from === from && c.to === to);
  if (dup) { toast('هذا المقطع في بطاقات حفظك أصلًا'); return; }
  store.data.cards.push({
    id: `c${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`,
    s, from, to, created: Date.now(), suspended: false,
    fsrs: createEmptyCard(new Date()),
  });
  store.save();
  toast(`أُضيف مقطع ${surahName(s)} ${arNum(from)}${to > from ? '–' + arNum(to) : ''} إلى الحفظ`);
}
function addCardList(list, label) {
  const sig = list.map(([s, a]) => `${s}:${a}`).join(',');
  if (store.data.cards.some((c) => c.sig === sig)) { toast('هذا المقطع في بطاقات حفظك أصلًا'); return; }
  store.data.cards.push({ id: `c${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`,
    s: list[0][0], from: list[0][1], to: list[list.length - 1][1], list, sig, label,
    created: Date.now(), suspended: false, fsrs: createEmptyCard(new Date()) });
  store.save(); toast(`أُضيف ${label} إلى الحفظ`);
}
function intervalLabel(due) {
  const mins = Math.round((new Date(due) - Date.now()) / 60000);
  if (mins < 60) return `بعد ${arNum(Math.max(1, mins))} دقيقة`;
  if (mins < 60 * 24) return `بعد ${arNum(Math.round(mins / 60))} ساعة`;
  const days = Math.round(mins / 1440);
  if (days < 30) return `بعد ${arNum(days)} ${days === 1 ? 'يوم' : 'أيام'}`;
  if (days < 365) return `بعد ${arNum(Math.round(days / 30))} شهر`;
  return `بعد ${arNum((days / 365).toFixed(1))} سنة`;
}
const session = { queue: [], i: 0, reveal: 0, done: 0 };

async function viewHifz() {
  setNav('hifz');
  app.innerHTML = loadingHTML;
  await loadQuran();
  const cards = store.data.cards;
  const now = new Date();
  const due = cards.filter((c) => !c.suspended && new Date(c.fsrs.due) <= now);
  const fresh = cards.filter((c) => (c.fsrs.reps || 0) === 0).length;
  const today = store.data.reviewLog.filter((r) =>
    new Date(r.ts).toDateString() === now.toDateString()).length;
  const mastered = cards.filter((c) => (c.fsrs.stability || 0) >= 21).length;
  const pct = cards.length ? Math.round(mastered / cards.length * 100) : 0;
  const surahOptions = DB.quran
    ? [...DB.surahMap.values()].sort((x, y) => x.n - y.n)
        .map((s) => `<option value="${s.n}">${arNum(s.n)}. ${esc(s.name)}</option>`).join('')
    : '';
  app.innerHTML = `<h1>الحفظ بالتكرار المتباعد</h1>
    <p class="muted">جدولة FSRS بمكتبة ts-fsrs، وتقييمك ذاتي صريح — لا ندّعي تصحيح تلاوتك.
      كل شيء على جهازك ويعمل دون اتصال.</p>
    <div class="card center">
      <div class="progress-ring" style="--p:${pct}" role="img" aria-label="نسبة الإتقان ${arNum(pct)} بالمئة"><i>${arNum(pct)}٪</i></div>
      <p class="muted" style="margin:.5rem 0 0">إتقان تقديري (استقرار ≥ ٢١ يومًا): ${arNum(mastered)} من ${arNum(cards.length)} بطاقة</p>
    </div>
    ${(() => {
      const days = new Set(store.data.reviewLog.map((r) => new Date(r.ts).toDateString()));
      let streak = 0; const d = new Date();
      if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1);
      while (days.has(d.toDateString())) { streak++; d.setDate(d.getDate() - 1); }
      const week = store.data.reviewLog.filter((r) => Date.now() - r.ts < 7 * 864e5).length;
      const month = store.data.reviewLog.filter((r) => Date.now() - r.ts < 30 * 864e5).length;
      const juzMap = Array.from({ length: 30 }, (_, i) => {
        const inJuz = cards.filter((c) => ayahOf(c.s, c.from)?.juz === i + 1);
        const done = inJuz.filter((c) => (c.fsrs.stability || 0) >= 21).length;
        return { n: i + 1, total: inJuz.length, done };
      });
      return `<div class="stats">
        <div class="stat"><b>${arNum(streak)}</b><span>سلسلة أيام متتالية</span></div>
        <div class="stat"><b>${arNum(week)}</b><span>مراجعة هذا الأسبوع</span></div>
        <div class="stat"><b>${arNum(month)}</b><span>مراجعة هذا الشهر</span></div>
      </div>
      <h2>خريطة إتقان الأجزاء</h2>
      <div class="juz-map" role="img" aria-label="خريطة إتقان الأجزاء الثلاثين">
        ${juzMap.map((j) => `<span class="juz-cell ${j.total ? (j.done === j.total ? 'full' : 'part') : ''}"
          title="الجزء ${arNum(j.n)}: ${arNum(j.done)} متقنة من ${arNum(j.total)} بطاقة">${arNum(j.n)}</span>`).join('')}
      </div>
      <p class="muted small">ذهبي: كل بطاقات الجزء متقنة (استقرار ≥ ٢١ يومًا) · زمردي فاتح: بطاقات قيد الحفظ · فارغ: لا بطاقات بعد.</p>`;
    })()}
    <div class="stats">
      <div class="stat"><b>${arNum(due.length)}</b><span>مستحقة الآن</span></div>
      <div class="stat"><b>${arNum(fresh)}</b><span>جديدة</span></div>
      <div class="stat"><b>${arNum(today)}</b><span>راجعتَها اليوم</span></div>
      <div class="stat"><b>${arNum(cards.length)}</b><span>كل البطاقات</span></div>
    </div>
    ${due.length ? `<p class="center"><button class="btn primary" id="startSession" type="button"
        style="min-height:58px;padding-inline:2.2rem;font-size:1.12rem">ابدأ جلسة المراجعة (${arNum(due.length)})</button></p>`
      : cards.length ? `<div class="empty">لا بطاقات مستحقة الآن. عد لاحقًا أو أضف مقطعًا جديدًا.</div>` : ''}
    <h2>إضافة مقطع للحفظ</h2>
    ${DB.quran ? `<form class="card" id="addCardForm"><div class="form-grid">
        <div><label for="acSurah">السورة</label><select id="acSurah">${surahOptions}</select></div>
        <div><label for="acFrom">من آية</label><input id="acFrom" type="number" min="1" value="1" required></div>
        <div><label for="acTo">إلى آية</label><input id="acTo" type="number" min="1" value="5" required></div>
        <button class="btn primary" type="submit">إضافة البطاقة</button></div>
      <p class="muted small">المقطع القصير (حتى خمس آيات) أصلح لجدولة التكرار من البطاقة الطويلة.</p></form>`
      : noDataHTML('بيانات المصحف')}
    ${DB.quran ? `<form class="card" id="addUnitForm"><b>إضافة بصفحة أو جزء</b>
      <div class="form-grid">
        <div><label for="auKind">الوحدة</label><select id="auKind">
          <option value="page">صفحة</option><option value="juz">جزء (أول ٥ آيات منه كبطاقة بداية)</option></select></div>
        <div><label for="auNum">الرقم</label><input id="auNum" type="number" min="1" max="604" value="1" required></div>
        <button class="btn" type="submit">إضافة</button></div>
      <p class="muted small">بطاقة الصفحة تشمل آياتها كلها ولو عبرت سورتين؛ بطاقة الجزء تبدأ بأول خمس آيات حتى لا تطول البطاقة.</p></form>` : ''}
    <h2>بطاقاتي (${arNum(cards.length)})</h2>
    <div id="cardList">${cards.length ? cards.map((c) => `
      <div class="card-item"><div><b>${esc(c.label || `${surahName(c.s)} ${arNum(c.from)}${c.to > c.from ? '–' + arNum(c.to) : ''}`)}</b>
        <div class="muted small">${c.suspended ? 'موقوفة مؤقتًا' : `الاستحقاق: ${intervalLabel(c.fsrs.due)}`}
        · مراجعات ${arNum(c.fsrs.reps || 0)} · إخفاقات ${arNum(c.fsrs.lapses || 0)}</div></div>
        <div class="row">
          <a class="btn small" href="#/read/${c.s}/${c.from}">قراءة</a>
          <button class="btn small" data-card-toggle="${c.id}" type="button">${c.suspended ? 'استئناف' : 'إيقاف مؤقت'}</button>
          <button class="btn small" data-card-master="${c.id}" type="button">أتقنتها نهائيًا</button>
          <button class="btn small danger" data-card-del="${c.id}" type="button">حذف</button>
        </div></div>`).join('')
      : `<div class="empty">لا بطاقات بعد. أضف مقطعًا من الأعلى، أو من لوحة أي آية في المصحف «إضافة للحفظ».</div>`}</div>
    <div class="card"><h3 style="margin-top:0">إعدادات الجدولة</h3>
      <label for="retention">نسبة الاحتفاظ المستهدفة: <b id="retentionVal">${arNum(Math.round((store.data.settings.retention || 0.9) * 100))}٪</b></label>
      <input id="retention" type="range" min="80" max="97" step="1"
        value="${Math.round((store.data.settings.retention || 0.9) * 100)}" style="width:100%;min-height:44px">
      <p class="muted small">الأعلى يعني مراجعات أكثر وفواصل أقصر. الافتراضي ٩٠٪.</p></div>`;
  $('#startSession')?.addEventListener('click', () => {
    session.queue = due.map((c) => c.id); session.i = 0; session.done = 0;
    viewReview();
  });
  $('#addCardForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const s = +$('#acSurah').value;
    const max = DB.bySurah.get(s)?.length || 1;
    let from = Math.min(max, Math.max(1, +$('#acFrom').value || 1));
    let to = Math.min(max, Math.max(from, +$('#acTo').value || from));
    addCard(s, from, to); viewHifz();
  });
  $('#addUnitForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const kind = $('#auKind').value;
    const n = Math.min(kind === 'page' ? 604 : 30, Math.max(1, +$('#auNum').value || 1));
    let verses = DB.quran.ayahs.filter((v) => v[kind] === n);
    if (kind === 'juz') verses = verses.slice(0, 5);
    addCardList(verses.map((v) => [v.s, v.a]), kind === 'page' ? `صفحة ${arNum(n)}` : `بداية الجزء ${arNum(n)}`);
    viewHifz();
  });
  $('#cardList').addEventListener('click', (e) => {
    const del = e.target.closest('[data-card-del]')?.dataset.cardDel;
    const tog = e.target.closest('[data-card-toggle]')?.dataset.cardToggle;
    const mast = e.target.closest('[data-card-master]')?.dataset.cardMaster;
    if (mast) { const c = store.data.cards.find((x) => x.id === mast);
      if (c) { c.suspended = true; c.mastered = true; store.save(); toast('خرجت من الجدولة وبقيت في سجلك'); viewHifz(); } }
    if (del) { store.data.cards = store.data.cards.filter((c) => c.id !== del); store.save(); viewHifz(); }
    if (tog) {
      const c = store.data.cards.find((x) => x.id === tog);
      if (c) { c.suspended = !c.suspended; store.save(); viewHifz(); }
    }
  });
  $('#retention').addEventListener('input', (e) => {
    store.data.settings.retention = +e.target.value / 100;
    $('#retentionVal').textContent = `${arNum(+e.target.value)}٪`;
    store.save();
  });
}

function viewReview() {
  setNav('hifz');
  if (session.i >= session.queue.length) {
    app.innerHTML = `<div class="card center"><div class="root-big">۞</div>
      <h1>انتهت الجلسة</h1><p>راجعتَ ${arNum(session.done)} بطاقة. تقبل الله.</p>
      <p><button class="btn primary" id="hifzBack" type="button">عودة للوحة الحفظ</button></p></div>`;
    $('#hifzBack').addEventListener('click', viewHifz);
    return;
  }
  const card = store.data.cards.find((c) => c.id === session.queue[session.i]);
  if (!card) { session.i++; viewReview(); return; }
  session.reveal = 0;
  const verses = card.list
    ? card.list.map(([s, a]) => ayahOf(s, a))
    : Array.from({ length: card.to - card.from + 1 }, (_, i) => ayahOf(card.s, card.from + i));
  const firstWords = (verses[0]?.t || '').split(/\s+/).slice(0, 4).join(' ');
  const render = () => {
    const mode = session.mode || 'ayah';
    const shown = verses.map((v, i) => {
      if (!v) return '';
      if (i < session.reveal) return `<span>${esc(v.t)} <span class="end" style="color:var(--gold-text)">﴿${arNum(v.a)}﴾</span></span>`;
      if (mode === 'firsts')
        return `<span>${esc(v.t.split(/\s+/).slice(0, 2).join(' '))}…</span> <span class="hidden-ayah" aria-hidden="true">${esc(v.t)}</span>`;
      if (mode === 'random')
        return `<span>${v.t.split(/\s+/).map((w, wi) =>
          wi % 3 === 2 ? `<span class="hidden-ayah" aria-hidden="true">${esc(w)}</span>` : esc(w)).join(' ')}</span>`;
      if (i === 0 && session.reveal === 0)
        return `<span>${esc(firstWords)}…</span> <span class="hidden-ayah" aria-hidden="true">${esc(v.t)}</span>`;
      return `<span class="hidden-ayah" aria-hidden="true">${esc(v.t)}</span>`;
    }).join(' ');
    const allShown = session.reveal >= verses.length;
    let rates = '';
    if (allShown) {
      const preview = scheduler().repeat(reviveCard(card), new Date());
      const defs = [[Rating.Again, 'مجددًا', 'again'], [Rating.Hard, 'صعب', ''],
                    [Rating.Good, 'جيد', 'good'], [Rating.Easy, 'سهل', '']];
      rates = `<div class="rate-grid" role="group" aria-label="قيّم تذكّرك">${defs.map(([r, label, cls]) =>
        `<button class="rate ${cls}" type="button" data-rate="${r}"><b>${label}</b>
         <span>${intervalLabel(preview[r].card.due)}</span></button>`).join('')}</div>`;
    }
    app.innerHTML = `<div class="spread"><h1 style="margin:0">جلسة مراجعة</h1>
        <span class="chip">${arNum(session.i + 1)} من ${arNum(session.queue.length)}</span></div>
      <p class="muted">سمّع المقطع من حفظك، واكشف آية آية عند الحاجة، ثم قيّم نفسك بصدق.</p>
      <div class="review-card">
        <p style="margin-top:0"><b>سورة ${esc(surahName(card.s))}</b>
          <span class="muted">الآيات ${arNum(card.from)}${card.to > card.from ? '–' + arNum(card.to) : ''}</span></p>
        <p class="quran-text">${shown}</p>
        <div class="row">
          ${!allShown ? `<button class="btn primary" id="revealBtn" type="button">
              ${session.reveal === 0 ? 'اكشف الآية الأولى' : 'اكشف الآية التالية'}</button>
            <button class="btn" id="revealAll" type="button">اكشف الكل</button>` : ''}
          <button class="btn" id="reviewListen" type="button">تلقين صوتي للمقطع</button>
          <label class="small muted" for="helpMode">وضع المساعدة</label>
          <select id="helpMode" style="width:auto;min-height:44px">
            <option value="ayah" ${session.mode === 'ayah' || !session.mode ? 'selected' : ''}>إخفاء آية آية</option>
            <option value="firsts" ${session.mode === 'firsts' ? 'selected' : ''}>أوائل الكلمات</option>
            <option value="random" ${session.mode === 'random' ? 'selected' : ''}>إخفاء كلمات متناثرة</option>
          </select>
        </div>${rates}
      </div>
      <p class="center"><button class="btn small" id="reviewEnd" type="button">إنهاء الجلسة والعودة</button></p>`;
    $('#revealBtn')?.addEventListener('click', () => { session.reveal++; render(); });
    $('#revealAll')?.addEventListener('click', () => { session.reveal = verses.length; render(); });
    $('#reviewListen')?.addEventListener('click', () => {
      const list = card.list || verses.map((v) => [v.s, v.a]);
      audio.queue = list.slice(1); playAyah(list[0][0], list[0][1]);
    });
    $('#helpMode')?.addEventListener('change', (e) => { session.mode = e.target.value; render(); });
    $('#reviewEnd')?.addEventListener('click', viewHifz);
    app.querySelectorAll('[data-rate]').forEach((b) => b.addEventListener('click', () => {
      const rating = +b.dataset.rate;
      const { card: next, log } = scheduler().next(reviveCard(card), new Date(), rating);
      card.fsrs = next;
      store.data.reviewLog.push({ cardId: card.id, ts: Date.now(), rating,
        state: log.state, scheduledDays: next.scheduled_days });
      store.save();
      session.done++; session.i++;
      viewReview();
    }));
  };
  render();
}


/* ---------- أدعية القرآن ---------- */
async function viewDuas(params) {
  setNav('duas');
  app.innerHTML = loadingHTML;
  if (!await loadQuran()) { app.innerHTML = `<h1>أدعية القرآن</h1>` + noDataHTML('بيانات المصحف'); return; }
  const cat = params.get('cat') || '';
  const q = normalize(params.get('q') || '');
  const favOnly = params.get('fav') === '1';
  let list = DUAS.map((d, i) => ({ d, i }));
  if (cat) list = list.filter(({ d }) => d[3] === cat);
  else if (!favOnly) { /* «الكل» بلا تكرار ولا تداخل: المديات المحتواة في أطول مدمجة */
    const seen = new Set();
    list = list.filter(({ d }) => { const k = `${d[0]}:${d[1]}-${d[2]}`;
      if (!DUA_MERGED.has(k) || seen.has(k)) return false; seen.add(k); return true; });
  }
  if (favOnly) list = list.filter(({ i }) => store.data.favDuas.includes(i));
  if (q) list = list.filter(({ d }) => normalize(d[4] + ' ' + d[5]).includes(q) ||
    normalize(ayahOf(d[0], d[1])?.simple || '').includes(q));
  const dayIdx = Math.floor(Date.now() / 864e5) % DUAS.length;
  const day = DUAS[dayIdx];
  app.innerHTML = `<h1>أدعية القرآن</h1>
    <p class="muted">${arNum(DUA_UNIQUE)} دعاءً بعد دمج المديات المتداخلة استخرجنا مرشحاته آليًا من نص Tanzil نفسه ثم راجعناه
      يدويًا آية آية وصنفناه تحريريًا في ${arNum(DUA_CATS.length)} تصنيفات (${arNum(DUAS.length)} بطاقة
      تصنيف و٨٦ مدى قبل الدمج؛ الدعاء الواحد قد يظهر في أكثر من تصنيف وبمدى أقصر داخل تصنيفه، وعرض «الكل» بلا تكرار ولا تداخل) — لا مصدر خارجي،
      والنص يعرض حرفيًا من المصحف بسياقه الكامل.</p>
    <article class="card dua-day"><div class="spread"><h2 style="margin:0">دعاء اليوم</h2>
      <span class="chip gold">${esc(refLabel(day[0], day[1], day[2]))}</span></div>
      <p class="quran-text">${rangeText(day[0], day[1], day[2])}</p>
      <p class="muted small">${esc(day[4])} — ${esc(day[5])}</p></article>
    <div class="row" role="group" aria-label="تصنيفات الأدعية">
      <a class="chip ${!cat && !favOnly ? 'gold' : ''}" style="padding:.5rem 1rem" href="#/duas">الكل (${arNum(DUA_UNIQUE)} مدمجًا بلا تداخل)</a>
      ${DUA_CATS.map(([id, name]) => `<a class="chip ${cat === id ? 'gold' : ''}" style="padding:.5rem 1rem"
        href="#/duas?cat=${id}">${name} (${arNum(DUAS.filter((d) => d[3] === id).length)})</a>`).join('')}
      <a class="chip ${favOnly ? 'gold' : ''}" style="padding:.5rem 1rem" href="#/duas?fav=1">مفضلتي (${arNum(store.data.favDuas.length)})</a>
    </div>
    <form class="searchbar" id="duaSearch" role="search" style="margin-top:.8rem">
      <input id="duaQ" type="search" value="${esc(params.get('q') || '')}" placeholder="ابحث بكلمة من الدعاء أو قائله…" aria-label="بحث الأدعية">
      <button class="btn" type="submit">بحث</button></form>
    <h2>${cat ? esc(DUA_CATS.find(([id]) => id === cat)?.[1] || '') : favOnly ? 'مفضلتي' : 'كل الأدعية'} (${arNum(list.length)})</h2>
    <div class="dua-grid">${list.map(({ d, i }) => `
      <article class="card dua-card" id="dua-${i}">
        <div class="spread"><span class="chip gold">${esc(refLabel(d[0], d[1], d[2]))}</span>
          <span class="chip">${esc(DUA_CATS.find(([id]) => id === d[3])?.[1] || '')}</span></div>
        <p class="quran-text">${rangeText(d[0], d[1], d[2])}</p>
        <p class="muted small"><b>القائل:</b> ${esc(d[4])} · ${esc(d[5])}</p>
        <div class="row">
          <button class="btn small" data-dua-listen="${i}" type="button">استماع</button>
          <button class="btn small" data-dua-fav="${i}" type="button">${store.data.favDuas.includes(i) ? 'إزالة من المفضلة' : 'مفضلة'}</button>
          <button class="btn small" data-dua-copy="${i}" type="button">نسخ مع الإسناد</button>
          <button class="btn small" data-dua-hifz="${i}" type="button">للحفظ</button>
          <button class="btn small" data-dua-full="${i}" type="button">عرض هادئ وعدّاد</button>
          <a class="btn small" href="#/read/${d[0]}/${d[1]}">في المصحف</a>
          <a class="btn small" href="#/tafsir/${d[0]}/${d[1]}">تفسيره</a>
        </div>
      </article>`).join('') || `<div class="empty">لا دعاء مطابق؛ جرّب تصنيفًا آخر أو كلمة أخرى.</div>`}</div>
    ${eduNote}`;
  $('#duaSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('#duaQ').value.trim();
    location.hash = `#/duas${v ? '?q=' + encodeURIComponent(v) : ''}`;
  });
  app.querySelectorAll('[data-dua-listen]').forEach((b) => b.addEventListener('click', () => {
    const d = DUAS[+b.dataset.duaListen]; playRange(d[0], d[1], d[2]);
  }));
  app.querySelectorAll('[data-dua-fav]').forEach((b) => b.addEventListener('click', () => {
    const i = +b.dataset.duaFav;
    const at = store.data.favDuas.indexOf(i);
    if (at >= 0) store.data.favDuas.splice(at, 1); else store.data.favDuas.push(i);
    store.save(); viewDuas(params);
  }));
  app.querySelectorAll('[data-dua-copy]').forEach((b) => b.addEventListener('click', () => {
    const d = DUAS[+b.dataset.duaCopy];
    const text = Array.from({ length: d[2] - d[1] + 1 }, (_, k) => ayahOf(d[0], d[1] + k)?.t || '').join(' ');
    navigator.clipboard?.writeText(`﴿${text}﴾ [${refLabel(d[0], d[1], d[2])}] — نص Tanzil (CC BY 3.0) عبر مدارات القرآن`)
      .then(() => toast('نُسخ الدعاء مع إسناده')).catch(() => toast('تعذّر النسخ في هذا المتصفح'));
  }));
  app.querySelectorAll('[data-dua-hifz]').forEach((b) => b.addEventListener('click', () => {
    const d = DUAS[+b.dataset.duaHifz]; addCard(d[0], d[1], d[2]);
  }));
  app.querySelectorAll('[data-dua-full]').forEach((b) => b.addEventListener('click', () => {
    const d = DUAS[+b.dataset.duaFull];
    let count = 0;
    app.innerHTML = `<div class="dua-focus">
      <p class="chip gold">${esc(refLabel(d[0], d[1], d[2]))} · ${esc(d[4])}</p>
      <p class="quran-text dua-focus-text">${rangeText(d[0], d[1], d[2])}</p>
      <p class="muted">${esc(d[5])}</p>
      <button class="counter" id="duaCounter" type="button" aria-label="عدّاد التكرار — اضغط للعد">
        <b id="duaCount">٠</b><span>اضغط للعدّ — عدّاد اختياري لا فضل مخصوص لعدد</span></button>
      <div class="row" style="justify-content:center">
        <button class="btn" id="duaCountReset" type="button">تصفير</button>
        <a class="btn primary" href="#/duas">عودة للأدعية</a>
      </div></div>`;
    $('#duaCounter').addEventListener('click', () => { count++; $('#duaCount').textContent = arNum(count); });
    $('#duaCountReset').addEventListener('click', () => { count = 0; $('#duaCount').textContent = arNum(0); });
  }));
}

/* ---------- قصص القرآن ---------- */
async function viewStories(id) {
  setNav('stories');
  app.innerHTML = loadingHTML;
  if (!await loadQuran()) { app.innerHTML = `<h1>قصص القرآن</h1>` + noDataHTML('بيانات المصحف'); return; }
  if (id) {
    const st = STORIES.find((x) => x[0] === id);
    if (!st) { app.innerHTML = `<div class="empty">قصة غير موجودة. <a href="#/stories">كل القصص</a></div>`; return; }
    const fav = store.data.favStories.includes(st[0]);
    app.innerHTML = `<p><a href="#/stories">← كل القصص</a></p>
      <h1>${esc(st[1])}</h1>
      <p class="muted">${esc(st[2])} · ملخص تعليمي من إعداد فريق التطبيق، ليس مرجعًا شرعيًا،
        والعبرة بالنص القرآني وتفاسيره المعتمدة. بلا صور أنبياء أو ملائكة أو صحابة.</p>
      <article class="card"><p style="font-size:1.12rem;line-height:2">${esc(st[3])}</p>
        <h3>عبر تعليمية</h3><ul>${st[4].map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
        <div class="row"><button class="btn small" id="storyFav" type="button">${fav ? 'إزالة من المفضلة' : 'حفظ في المفضلة'}</button></div>
      </article>
      <h2>مواضع القصة في السور (${arNum(st[5].length)})</h2>
      ${st[5].map(([s, f, t]) => `<article class="card">
        <div class="spread"><b>${esc(refLabel(s, f, t))}</b>
          <span class="row"><a class="btn small" href="#/read/${s}/${f}">في المصحف</a>
          <a class="btn small" href="#/tafsir/${s}/${f}">التفسير</a>
          <button class="btn small" data-story-listen="${s}:${f}:${t}" type="button">استماع</button></span></div>
        <p class="quran-text">${rangeText(s, f, Math.min(t, f + 6))}${t - f > 6 ? ' <span class="muted">… (افتح في المصحف لإتمام المقطع)</span>' : ''}</p>
      </article>`).join('')}
      <article class="card"><h3 style="margin-top:0">اختبار فهم</h3>
        <p><b>${esc(st[6][0])}</b></p>
        <div class="rate-grid" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr))">
          ${st[6][1].map((o, i) => `<button class="rate" type="button" data-story-opt="${i}"><b>${esc(o)}</b></button>`).join('')}
        </div><div id="storyFeedback"></div></article>
      ${eduNote}`;
    $('#storyFav').addEventListener('click', () => {
      const at = store.data.favStories.indexOf(st[0]);
      if (at >= 0) store.data.favStories.splice(at, 1); else store.data.favStories.push(st[0]);
      store.save(); viewStories(id);
    });
    app.querySelectorAll('[data-story-listen]').forEach((b) => b.addEventListener('click', () => {
      const [s, f, t] = b.dataset.storyListen.split(':').map(Number); playRange(s, f, t);
    }));
    app.querySelectorAll('[data-story-opt]').forEach((b) => b.addEventListener('click', () => {
      const ok = +b.dataset.storyOpt === st[6][2];
      $('#storyFeedback').innerHTML = `<p class="notice">${ok ? 'أحسنت — إجابة صحيحة.' :
        `ليست الصحيحة؛ الصواب: ${esc(st[6][1][st[6][2]])}.`}</p>`;
    }));
    return;
  }
  app.innerHTML = `<h1>قصص القرآن</h1>
    <p class="muted">${arNum(STORIES.length)} قصة مكتملة الملخص والمراجعة مقابل آياتها — نعلن العدد الحقيقي
      ولا نحشو القائمة لبلوغ رقم. الترتيب تعليمي تقريبي لا قطعي، والملخصات من إعدادنا موسومة
      بأنها ليست مرجعًا شرعيًا، وبلا صور أشخاص إطلاقًا.</p>
    <div class="story-timeline">${STORIES.map((st, i) => `
      <a class="story-card" href="#/stories/${st[0]}">
        <span class="story-num">${arNum(i + 1)}</span>
        <span><b>${esc(st[1])}</b><span class="muted small" style="display:block">${esc(st[2])} ·
          ${arNum(st[5].length)} مواضع في السور${store.data.favStories.includes(st[0]) ? ' · في مفضلتك' : ''}</span>
        <span class="story-sum">${esc(st[3].slice(0, 150))}…</span></span>
      </a>`).join('')}</div>
    ${eduNote}`;
}

/* ---------- التجويد ---------- */
async function viewTajweed(id) {
  setNav('tajweed');
  app.innerHTML = loadingHTML;
  if (!await loadQuran()) { app.innerHTML = `<h1>التجويد</h1>` + noDataHTML('بيانات المصحف'); return; }
  if (id) {
    const idx = TAJWEED.findIndex((l) => l[0] === id);
    const l = TAJWEED[idx];
    if (!l) { app.innerHTML = `<div class="empty">درس غير موجود. <a href="#/tajweed">كل الدروس</a></div>`; return; }
    const done = store.data.doneLessons.includes(l[0]);
    app.innerHTML = `<p><a href="#/tajweed">← كل دروس التجويد</a></p>
      <h1>${arNum(idx + 1)}. ${esc(l[1])}</h1>
      <p class="notice"><b>هدف الدرس:</b> ${esc(l[2])}</p>
      <article class="card">${l[3].map((p) => `<p style="font-size:1.1rem;line-height:2">${esc(p)}</p>`).join('')}
        <p class="error-box"><b>أخطاء شائعة:</b> ${esc(l[4])}</p></article>
      <h2>أمثلة من المصحف (${arNum(l[5].length)})</h2>
      ${l[5].map(([s, a, note]) => `<article class="card">
        <div class="spread"><b>${esc(refLabel(s, a, a))}</b>
          <span class="row"><a class="btn small" href="#/read/${s}/${a}">في المصحف</a>
          <button class="btn small" data-taj-listen="${s}:${a}" type="button">استماع</button></span></div>
        <p class="quran-text">${rangeText(s, a, a)}</p>
        <p class="muted">${esc(note)}</p></article>`).join('')}
      <h2>تدريب تعرّف (${arNum(l[6].length)} أسئلة)</h2>
      <div id="tajQuiz">${l[6].map((qq, qi) => `<article class="card" data-quiz="${qi}">
        <p><b>${arNum(qi + 1)}. ${esc(qq[0])}</b></p>
        <div class="rate-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">
          ${qq[1].map((o, oi) => `<button class="rate" type="button" data-q="${qi}" data-o="${oi}"><b>${esc(o)}</b></button>`).join('')}
        </div><div class="quiz-feedback"></div></article>`).join('')}</div>
      <p class="center"><button class="btn ${done ? '' : 'primary'}" id="lessonDone" type="button">
        ${done ? 'أنجزت هذا الدرس — اضغط لإلغاء الإنجاز' : 'علّم الدرس منجزًا'}</button></p>
      <div class="toolbar spread">
        ${idx > 0 ? `<a class="btn" href="#/tajweed/${TAJWEED[idx - 1][0]}">الدرس السابق</a>` : '<span></span>'}
        ${idx < TAJWEED.length - 1 ? `<a class="btn primary" href="#/tajweed/${TAJWEED[idx + 1][0]}">الدرس التالي</a>` : ''}
      </div>
      <p class="notice">${esc(TAJWEED_NOTE)}</p>${eduNote}`;
    let answered = 0, correct = 0;
    app.querySelectorAll('[data-taj-listen]').forEach((b) => b.addEventListener('click', () => {
      const [s, a] = b.dataset.tajListen.split(':').map(Number); playAyah(s, a);
    }));
    app.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => {
      const qi = +b.dataset.q, oi = +b.dataset.o, qq = l[6][qi];
      const card = b.closest('[data-quiz]');
      if (card.dataset.done) return;
      card.dataset.done = '1'; answered++;
      const ok = oi === qq[2]; if (ok) correct++;
      card.querySelector('.quiz-feedback').innerHTML =
        `<p class="notice">${ok ? 'صحيح.' : `ليس صحيحًا؛ الصواب: ${esc(qq[1][qq[2]])}.`} ${esc(qq[3])}</p>`;
      card.querySelectorAll('[data-q]').forEach((x) => { x.disabled = true; });
      if (answered === l[6].length) {
        const best = store.data.quizBest[l[0]] || 0;
        if (correct > best) { store.data.quizBest[l[0]] = correct; store.save(); }
        toast(`نتيجتك في الدرس: ${arNum(correct)} من ${arNum(l[6].length)}`);
      }
    }));
    $('#lessonDone').addEventListener('click', () => {
      const at = store.data.doneLessons.indexOf(l[0]);
      if (at >= 0) store.data.doneLessons.splice(at, 1); else store.data.doneLessons.push(l[0]);
      store.save(); viewTajweed(id);
    });
    return;
  }
  app.innerHTML = `<h1>التجويد</h1>
    <p class="muted">مسار ${arNum(TAJWEED.length)} درسًا من الأساس إلى التطبيق، كل درس بثلاثة أمثلة
      قرآنية موثقة المواضع وخمسة أسئلة بتعليلها. أنجزتَ ${arNum(store.data.doneLessons.length)} من ${arNum(TAJWEED.length)}.</p>
    <div class="progress-track" role="progressbar" aria-valuenow="${store.data.doneLessons.length}"
      aria-valuemin="0" aria-valuemax="${TAJWEED.length}" aria-label="تقدم دروس التجويد">
      <span style="width:${Math.round(store.data.doneLessons.length / TAJWEED.length * 100)}%"></span></div>
    <div class="lesson-list">${TAJWEED.map((l, i) => `
      <a class="lesson-card" href="#/tajweed/${l[0]}">
        <span class="story-num">${arNum(i + 1)}</span>
        <span><b>${esc(l[1])}</b><span class="muted small" style="display:block">${esc(l[2])}
          ${store.data.doneLessons.includes(l[0]) ? ' · منجز' : ''}
          ${store.data.quizBest[l[0]] != null ? ` · أفضل نتيجة ${arNum(store.data.quizBest[l[0]])}/${arNum(l[6].length)}` : ''}</span></span>
      </a>`).join('')}</div>
    <p class="notice">${esc(TAJWEED_NOTE)}</p>${eduNote}`;
}

/* ---------- القراءات ---------- */
async function viewQiraat(params) {
  setNav('qiraat');
  app.innerHTML = loadingHTML;
  if (!await loadQuran()) { app.innerHTML = `<h1>القراءات</h1>` + noDataHTML('بيانات المصحف'); return; }
  const verse = params.get('verse') || '';
  const q = normalize(params.get('q') || '');
  let list = QIRAAT_VARIANTS;
  if (verse) { const [vs, va] = verse.split(':').map(Number);
    list = list.filter((v) => v[0] === vs && va >= v[1] && va <= (v[9] || v[1])); }
  if (q) list = list.filter((v) => normalize(v[2] + ' ' + v[5] + ' ' + v[6]).includes(q));
  const readerList = q ? QIRAAT_READERS.filter(([name, narrators, city, , def]) =>
    normalize(name + ' ' + narrators + ' ' + city + ' ' + def).includes(q)) : QIRAAT_READERS;
  app.innerHTML = `<h1>القراءات</h1>
    <p class="muted">قسم تعريفي مقارن: رواية <b>حفص عن عاصم</b> هي الأساس المعروض في المصحف من Tanzil،
      وهنا بطاقات القراء السبعة ورواتهم الأربعة عشر و${arNum(QIRAAT_VARIANTS.length)} موضع فرق
      جمعناه يدويًا، ولكل فرق مصدره وحالة مراجعته في بطاقته. <b>بعض الفروق منسوبة
      لقراء خارج السبعة</b> (يعقوب وأبو جعفر وخلف ورويس من العشرة) ويُعلن ذلك في
      كل بطاقة. <b>قوائم النسبة مختصرة تعليمية لا حاصرة</b> لكل القراء العشرة ورواتهم، فغياب اسم من قائمة لا يعني أنه لا يقرأ بذلك الوجه. <b>لا ندعي سبع قراءات كاملة</b> ولا مصحفًا بكل رواية،
      وغياب فرق لآية يعني أنه غير مسجل في قائمتنا المختارة لا أنه لا فرق فيها.</p>
    <h2>القراء السبعة ورواتهم</h2>
    <div class="grid grid-sections">${readerList.map(([name, narrators, city, death, def]) => `
      <article class="section-card" style="cursor:default"><span class="ico">${icon('qiraat')}</span>
        <b>${esc(name)}</b><span>راوياه: ${esc(narrators)} · ${esc(city)} · توفي ${esc(death)}</span>
        <span style="margin-top:.4rem">${esc(def)}</span></article>`).join('')}</div>
    <h2>مواضع الفروق المختارة (${arNum(list.length)}${verse ? ` لآية ${esc(verse)}` : ''})</h2>
    <form class="searchbar" id="qiraatSearch" role="search">
      <input id="qiraatQ" type="search" value="${esc(params.get('q') || '')}"
        placeholder="ابحث باسم قارئ أو راوٍ (ورش، قالون…) أو نوع فرق أو كلمة…" aria-label="بحث فروق القراءات">
      <button class="btn" type="submit">بحث</button></form>
    ${verse && !list.length ? `<div class="empty">لا فرق مسجل لهذه الآية في قائمتنا المختارة (${arNum(QIRAAT_VARIANTS.length)} موضعًا) — هذا حدّ قائمتنا لا حكم على الآية.</div>` : ''}
    <div>${list.map((v) => `<article class="card qiraat-card">
      <div class="spread"><b>${esc(refLabel(v[0], v[1], v[9] || v[1]))}</b>
        <span class="row"><span class="chip">${esc(v[5])}</span>
        <a class="btn small" href="#/read/${v[0]}/${v[1]}">في المصحف</a></span></div>
      <p class="quran-text">${rangeText(v[0], v[1], v[9] || v[1])}</p>
      <div class="compare-grid">
        <div class="variant-box"><span class="chip gold">حفص عن عاصم (الأساس)</span>
          <p class="quran-text">${esc(v[3])}</p></div>
        <div class="variant-box"><span class="chip">${esc(v[2])}</span>
          <p class="quran-text">${esc(v[4])}</p></div>
      </div>
      <p class="muted">${esc(v[6])}</p>
      <p class="muted small"><b>مصدر هذا الفرق:</b> ${esc(v[7] || QIRAAT_SOURCE)} ·
        <b>حالة مراجعته:</b> ${esc(v[8] || 'غير مسجلة')}</p>
    </article>`).join('')}</div>
    <p class="notice"><b>مصدر الفروق وحالة مراجعتها:</b> ${esc(QIRAAT_SOURCE)}.
      لا صوت بغير حفص عندنا، فلا محاكاة صوتية لرواية أخرى.</p>
    ${eduNote}`;
  $('#qiraatSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('#qiraatQ').value.trim();
    location.hash = `#/qiraat${v ? '?q=' + encodeURIComponent(v) : ''}`;
  });
}

/* ---------- الاستكشاف: موضوعات + شبكة علاقات آية ---------- */
function verseRelations(s, a) {
  const rel = [];
  const topics = TOPICS.filter((t) => t[4].some(([ts, ta]) => ts === s && ta === a));
  topics.forEach((t) => rel.push({ kind: 'موضوع', label: t[1], href: `#/explore?topic=${t[0]}`,
    why: `لأنها في موضوع «${t[1]}»` }));
  DUAS.forEach((d) => { if (d[0] === s && a >= d[1] && a <= d[2])
    rel.push({ kind: 'دعاء', label: DUA_CATS.find(([id]) => id === d[3])?.[1] || 'دعاء',
      href: `#/duas?cat=${d[3]}`, why: `لأنها من أدعية ${d[4]}` }); });
  STORIES.forEach((st) => { if (st[5].some(([ss, f, t]) => ss === s && a >= f && a <= t))
    rel.push({ kind: 'قصة', label: st[1], href: `#/stories/${st[0]}`, why: `لأنها من مواضع ${st[1]}` }); });
  QIRAAT_VARIANTS.forEach((v) => { if (v[0] === s && a >= v[1] && a <= (v[9] || v[1]))
    rel.push({ kind: 'قراءات', label: v[2], href: `#/qiraat?verse=${s}:${a}`, why: 'لأن فيها فرق رواية موثقًا عندنا' }); });
  TAJWEED.forEach((l) => { if (l[5].some(([ls, la]) => ls === s && la === a))
    rel.push({ kind: 'تجويد', label: l[1], href: `#/tajweed/${l[0]}`, why: `لأنها مثال في درس ${l[1]}` }); });
  return rel;
}
async function viewExplore(params) {
  setNav('explore');
  app.innerHTML = loadingHTML;
  if (!await loadQuran()) { app.innerHTML = `<h1>الاستكشاف</h1>` + noDataHTML('بيانات المصحف'); return; }
  const topicId = params.get('topic') || '';
  const verse = params.get('verse') || '';
  if (verse) {
    const [s, a] = verse.split(':').map(Number);
    const rel = verseRelations(s, a);
    const muta = await loadMuta();
    const mutaGroups = (muta || []).filter((g) => g.verses.includes(verse));
    const nodes = [
      { kind: 'تفسير', label: 'تفسير الآية', href: `#/tafsir/${s}/${a}`, why: 'البغوي وابن كثير' },
      { kind: 'معجم', label: 'كلمات الآية وجذورها', href: `#/lexicon?verse=${s}:${a}`, why: 'صرف كل كلمة ومعاني غريبها' },
      ...rel,
      ...(mutaGroups.length ? [{ kind: 'متشابهات', label: `${arNum(mutaGroups.length)} مجموعة متشابهة`,
        href: `#/mutashabihat?verse=${s}:${a}`, why: 'آيات تقاربها لفظًا' }] : []),
      { kind: 'حفظ', label: 'إضافة للحفظ', href: '#/hifz', why: 'بطاقة تكرار متباعد', action: 'hifz' },
    ].slice(0, 12);
    app.innerHTML = `<p><a href="#/explore">← الاستكشاف</a></p>
      <h1>شبكة علاقات ${esc(refLabel(s, a, a))}</h1>
      <p class="muted">كل عقدة حول الآية تحمل سبب ظهورها؛ العلاقات مشتقة من جداول الأقسام نفسها
        (موضوعات وأدعية وقصص وقراءات وتجويد ومتشابهات) فلا مصدر خارجي جديد.</p>
      <div class="orbital orbital-verse" role="navigation" aria-label="علاقات الآية على مدار حولها">
        <svg class="orbital-rings" viewBox="0 0 200 200" aria-hidden="true">
          <g fill="none" stroke="var(--gold)" stroke-width=".7">
            <circle cx="100" cy="100" r="50" opacity=".45"/><circle cx="100" cy="100" r="82" opacity=".3"/>
          </g></svg>
        <div class="orbital-spin slow">${nodes.map((nd, i) => {
          const ang = (360 / nodes.length) * i;
          const r = i % 2 ? 82 : 50;
          return `<span class="orbit-node" style="--r:${r};--a:${ang}deg">
            <a href="${nd.href}" ${nd.action ? `data-rel-action="${nd.action}"` : ''}
              aria-label="${esc(nd.kind)}: ${esc(nd.label)}"><span class="orbit-label">${esc(nd.kind)}</span></a></span>`;
        }).join('')}</div>
        <a class="orbital-core" href="#/read/${s}/${a}" aria-label="الآية في المصحف">
          ${icon('mushaf')}<b>${esc(verseRef(s, a))}</b><span>في المصحف</span></a>
      </div>
      <article class="card"><p class="quran-text">${rangeText(s, a, a)}</p></article>
      <h2>العلاقات وأسبابها (${arNum(nodes.length)})</h2>
      <div>${nodes.map((nd) => `<a class="result" href="${nd.href}" ${nd.action ? `data-rel-action="${nd.action}"` : ''}>
        <span class="ref">${esc(nd.kind)}</span>
        <span style="display:block"><b>${esc(nd.label)}</b> — ${esc(nd.why)}</span></a>`).join('')}</div>
      ${eduNote}`;
    app.querySelectorAll('[data-rel-action="hifz"]').forEach((el) =>
      el.addEventListener('click', () => addCard(s, a, a)));
    return;
  }
  if (topicId) {
    const t = TOPICS.find((x) => x[0] === topicId);
    if (!t) { app.innerHTML = `<div class="empty">موضوع غير موجود. <a href="#/explore">كل الموضوعات</a></div>`; return; }
    app.innerHTML = `<p><a href="#/explore">← كل الموضوعات</a></p>
      <h1>${esc(t[1])}</h1><p class="muted">${esc(t[2])} · ${esc(t[3])} ·
        ${arNum(t[4].length)} آية مربوطة تحريريًا عندنا (اجتهاد تنظيمي لا تصنيف شرعي ملزم)</p>
      ${t[4].map(([s, a]) => `<a class="result" href="#/read/${s}/${a}">
        <span class="ref">سورة ${esc(verseRef(s, a))}</span>
        <span class="snippet">${esc(snippet(s, a, 260))}</span></a>
        <p class="row" style="margin:.2rem 0 .8rem">
          <a class="btn small" href="#/tafsir/${s}/${a}">تفسيرها</a>
          <a class="btn small" href="#/explore?verse=${s}:${a}">شبكة علاقاتها</a></p>`).join('')}
      ${eduNote}`;
    return;
  }
  const groups = [...new Set(TOPICS.map((t) => t[2]))];
  const links = TOPICS.reduce((n, t) => n + t[4].length, 0);
  const [ds, da] = ayahOfDay();
  app.innerHTML = `<h1>الاستكشاف</h1>
    <p class="muted">${arNum(TOPICS.length)} موضوعًا تحريريًا و${arNum(links)} ربط آية–موضوع
      (نواة راجعناها يدويًا ثم توسعة بعلامات لفظية صريحة من نص المصحف نفسه بحد
      ٥٠ آية للموضوع، شُدّدت علاماتها بحذف المشترك اللفظي بمعنى آخر والذكر العارض؛
      وعينات عشوائية ١٠٠ ربط ببذور موثقة قرأناها آية آية: ٨٩–٩٤ واضحة الدلالة
      والباقي حدّية في الغالب (ذكر عارض أو مفهوم مجاور)، وحذفنا أنماط
      المضللات التي أمسكتها العينات — اجتهاد تنظيمي لا تصنيف شرعي ملزم،
      ولا ندعي مراجعة يدوية لكل ربط ولا نسبة أعلى مما أثبتته العينات)، وشبكة علاقات لكل آية,
      ومسارات قراءة موضوعية، وآية اليوم.</p>
    <article class="card ayah-day"><div class="spread"><h2 style="margin:0">آية اليوم</h2>
      <span class="chip gold">سورة ${esc(verseRef(ds, da))}</span></div>
      <p class="quran-text">${rangeText(ds, da, da)}</p>
      <div class="row"><a class="btn small primary" href="#/explore?verse=${ds}:${da}">شبكة علاقاتها</a>
      <a class="btn small" href="#/read/${ds}/${da}">في المصحف</a></div></article>
    <h2>مسارات قراءة موضوعية</h2>
    <div class="grid grid-sections">${READING_PATHS.map(([id, title, desc, verses]) => `
      <article class="section-card" style="cursor:default"><span class="ico">${icon('explore')}</span>
        <b>${esc(title)}</b><span>${esc(desc)}</span>
        <span class="row" style="margin-top:.5rem">${verses.map(([s, a], i) =>
          `<a class="chip gold" style="padding:.35rem .7rem" href="#/read/${s}/${a}">${arNum(i + 1)}. ${esc(verseRef(s, a))}</a>`).join('')}</span>
      </article>`).join('')}</div>
    ${groups.map((g) => `<h2>${esc(g)}</h2>
      <div class="grid grid-sections">${TOPICS.filter((t) => t[2] === g).map((t) => `
        <a class="section-card" href="#/explore?topic=${t[0]}"><span class="ico">${icon('explore')}</span>
          <b>${esc(t[1])}</b><span>${esc(t[3])} · ${arNum(t[4].length)} آية</span></a>`).join('')}</div>`).join('')}
    ${eduNote}`;
}


/* ---------- علاماتي: علامات وملاحظات وتصدير/استيراد ---------- */
async function viewMarks() {
  setNav('marks');
  app.innerHTML = loadingHTML;
  await loadQuran();
  const marks = [...store.data.bookmarks].sort((x, y) => y.ts - x.ts);
  const notes = Object.entries(store.data.notes);
  app.innerHTML = `<h1>علاماتي</h1>
    <p class="muted">علاماتك وملاحظاتك وبطاقات حفظك وآخر موضع قراءة — كلها على جهازك فقط، لا حساب ولا خادم.</p>
    ${store.data.last ? `<div class="continue-card"><div><b>آخر موضع قراءة</b>
      <div class="muted">سورة ${esc(verseRef(store.data.last.s, store.data.last.a))}</div></div>
      <a class="btn primary" href="#/read/${store.data.last.s}/${store.data.last.a}">متابعة</a></div>` : ''}
    <h2>العلامات (${arNum(marks.length)})</h2>
    ${marks.length ? marks.map((b) => `<div class="card-item">
        <a href="#/read/${b.s}/${b.a}" style="color:var(--text)"><b>سورة ${esc(verseRef(b.s, b.a))}</b>
        <span class="muted" style="display:block;font-family:var(--font-quran);font-size:1.2rem">${esc(snippet(b.s, b.a, 140))}</span></a>
        <button class="btn small danger" data-unmark="${b.s}:${b.a}" type="button">إزالة</button></div>`).join('')
      : `<div class="empty">لا علامات بعد. من لوحة أي آية في المصحف اختر «علامة».</div>`}
    <h2>مفضلتي</h2>
    <div class="row">
      <a class="btn" href="#/duas?fav=1">أدعية مفضلة (${arNum(store.data.favDuas.length)})</a>
      <a class="btn" href="#/stories">قصص مفضلة (${arNum(store.data.favStories.length)})</a>
      <a class="btn" href="#/tajweed">دروس منجزة (${arNum(store.data.doneLessons.length)}/${arNum(TAJWEED.length)})</a>
    </div>
    <h2>الملاحظات (${arNum(notes.length)})</h2>
    ${notes.length ? notes.map(([k, t]) => { const [s, a] = k.split(':').map(Number); return `
      <div class="card-item"><div><a href="#/read/${s}/${a}"><b>سورة ${esc(verseRef(s, a))}</b></a>
        <div>${esc(t)}</div></div>
        <button class="btn small danger" data-unnote="${k}" type="button">حذف</button></div>`; }).join('')
      : `<div class="empty">لا ملاحظات بعد. من لوحة أي آية اختر «ملاحظة».</div>`}
    <h2>نسخة احتياطية</h2>
    <div class="card"><p>صدّر كل بياناتك المحلية (علامات، ملاحظات، بطاقات حفظ وسجل مراجعاتها، إعدادات) في ملف JSON،
      واستورده على جهاز آخر. الاستيراد يستبدل البيانات الحالية.</p>
      <div class="row">
        <button class="btn primary" id="exportBtn" type="button">تصدير JSON</button>
        <label class="btn" for="importFile">استيراد JSON</label>
        <input id="importFile" type="file" accept="application/json,.json" hidden>
      </div></div>`;
  app.addEventListener('click', function handler(e) {
    const un = e.target.closest('[data-unmark]')?.dataset.unmark;
    const unn = e.target.closest('[data-unnote]')?.dataset.unnote;
    if (un) { const [s, a] = un.split(':').map(Number);
      store.data.bookmarks = store.data.bookmarks.filter((b) => !(b.s === s && b.a === a));
      store.save(); app.removeEventListener('click', handler); viewMarks(); }
    if (unn) { delete store.data.notes[unn]; store.save();
      app.removeEventListener('click', handler); viewMarks(); }
  });
  $('#exportBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ app: 'madarat-quran', version: 1,
      exportedAt: new Date().toISOString(), data: store.data }, null, 2)],
      { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'madarat-quran-backup.json';
    a.click(); URL.revokeObjectURL(a.href);
    toast('صُدّرت نسختك الاحتياطية');
  });
  $('#importFile').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const data = parsed.data || parsed;
      if (!Array.isArray(data.bookmarks) || !Array.isArray(data.cards) || typeof data.notes !== 'object')
        throw new Error('shape');
      store.replace({ bookmarks: data.bookmarks, notes: data.notes, last: data.last || null,
        cards: data.cards, reviewLog: data.reviewLog || [],
        favDuas: data.favDuas || [], favStories: data.favStories || [],
        doneLessons: data.doneLessons || [], quizBest: data.quizBest || {},
        settings: { theme: '', fontScale: 1, retention: 0.9, reciter: 'ar.alafasy', ...(data.settings || {}) } });
      toast('استُوردت بياناتك بنجاح'); viewMarks();
    } catch { toast('ملف غير صالح؛ لم تتغير بياناتك'); }
  });
}

/* ---------- المصادر والمنهجية ---------- */
async function viewSources() {
  setNav('sources');
  app.innerHTML = loadingHTML;
  const prov = await loadProvenance();
  const provEntries = [];
  const walk = (node, path) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach((x, i) => walk(x, `${path}[${i}]`)); return; }
    const keys = Object.keys(node);
    if (keys.some((k) => /license|رخص|source|مصدر|sha|hash|بصمة/i.test(k)) &&
        keys.some((k) => /name|file|title|اسم|ملف/i.test(k))) provEntries.push(node);
    else keys.forEach((k) => walk(node[k], path ? `${path}.${k}` : k));
  };
  if (prov) walk(prov, '');
  app.innerHTML = `<h1>المصادر والمنهجية</h1>
    <p class="notice"><b>وسم المادة التعليمية:</b> مدارات القرآن مادة تعليمية مبسطة من إعدادنا،
      ليست مرجعًا شرعيًا ولا تغني عن أهل العلم، ولا تُقدَّم فيها فتوى أو حكم.
      كل معلومة منقولة منسوبة لمصدرها أدناه، وأي شرح من عندنا موسوم بذلك صراحة.</p>
    <article class="card source-card"><h3>نص المصحف — Tanzil</h3>
      <p class="lic">رخصة CC BY 3.0 — نسخ حرفي فقط دون أي تغيير، مع إظهار المصدر وإبقاء إشعار الحقوق.</p>
      <p>النص المعروض حرفيًا كما في مصدره؛ طبقات البحث والتحليل فهارس منفصلة لا تمس النص.
        المصدر: <a href="https://tanzil.net" target="_blank" rel="noopener">tanzil.net</a> ·
        <a href="https://tanzil.net/docs/text_license" target="_blank" rel="noopener">نص الرخصة</a></p></article>
    <article class="card source-card"><h3>الصرف والجذور — Quranic Arabic Corpus</h3>
      <p class="lic">ترويسة ملفه: رخصة GNU GPL مع شروط أضيق — نسخ حرفي فقط والتغيير ممنوع،
        إسناد واضح ورابط، وإبقاء إشعار الحقوق.</p>
      <p>لذلك يُشحن ملفه الأصلي حرفيًا كما هو داخل التطبيق ويُفكّ ويُفهرس في متصفحك وقت
        التشغيل؛ لا نعيد توزيع أي نسخة محوَّلة منه. المصدر:
        <a href="https://corpus.quran.com" target="_blank" rel="noopener">corpus.quran.com</a></p></article>
    <article class="card source-card"><h3>التفاسير — spa5k/tafsir_api</h3>
      <p class="lic">المستودع موسوم MIT، لكن ذلك لا يمنح بالضرورة حقوق نصوص التفاسير نفسها.</p>
      <p>لذلك نختار تفاسير كلاسيكية انقضت حقوق مؤلفيها، ونسجل مصدر كل تفسير على حدة،
        التفاسير العاملة محسومة: معالم التنزيل للبغوي (تغطية ٩٩٫٩٨٪) وتفسير القرآن العظيم لابن كثير (١٠٠٪). الجلالين مستبعد من الشحن لأن فجواته ٣٫٦٢٪ فوق حد القبول ٠٫٥٪ في المواصفة، وبياناته محفوظة في المشروع دون حذف؛ ويُضاف تفسير ثالث متى توفر كلاسيكي مرخّص بفجوات ≤٠٫٥٪. نص المقطع في البغوي وابن كثير مكرر على آيات متتالية من المصدر (نصوص متميزة ٢٬١٧١ و١٬٩١١)، فالتغطية وجود نص لا شرح خاص بكل آية.
        المصدر: <a href="https://github.com/spa5k/tafsir_api" target="_blank" rel="noopener">github.com/spa5k/tafsir_api</a></p></article>
    <article class="card source-card"><h3>معاني الكلمات الغريبة — الموسوعة القرآنية (Quranpedia)</h3>
      <p class="lic">استخدام حر داخل التطبيقات والمواقع دون اشتراط إسناد (نُسنده هنا تقديرًا)؛
        إعادة نشر البيانات كقاعدة قابلة للتنزيل تشترط الإسناد وذكر إصدار التفريغ.</p>
      <p>شرح الكلمات الغريبة من أربعة كتب: السراج في بيان غريب القرآن للخضيري، وكلمات القرآن،
        وتذكرة الأريب في تفسير الغريب، والتبيان في تفسير غريب القرآن لابن الهائم.
        التغطية ٤٬٧٧٥ من ٦٬٢٣٦ آية (٧٦٫٦٪)؛ بقية الآيات لا كلمات غريبة مشروحة في المصدر.
        المصدر: <a href="https://quranpedia.net" target="_blank" rel="noopener">quranpedia.net</a></p></article>
    <article class="card source-card"><h3>التلاوة — AlQuran Cloud</h3>
      <p class="lic">بث تعليمي من مصدره دون تنزيل أو إعادة توزيع؛ الحقوق للقارئ.</p>
      <p>القارئ الافتراضي: ${esc(RECITER.name)}،
        ويُوقف أي قارئ فورًا عند أي طلب. المصدر:
        <a href="https://alquran.cloud" target="_blank" rel="noopener">alquran.cloud</a></p></article>
    <article class="card source-card"><h3>جدولة الحفظ — ts-fsrs</h3>
      <p class="lic">رخصة MIT — الإصدار 6.0.1 مضمّن في <span dir="ltr">vendor/ts-fsrs</span> مع رخصته،
        واعتماديته srs-kit 1.0.1 برخصة BSD-3 في <span dir="ltr">vendor/srs-kit</span>.</p>
      <p>المصدر: <a href="https://github.com/open-spaced-repetition/ts-fsrs" target="_blank" rel="noopener">github.com/open-spaced-repetition/ts-fsrs</a></p></article>
    <article class="card source-card"><h3>الخطوط</h3>
      <p class="lic">Amiri وTajawal برخصة SIL Open Font License 1.1، ملفا الرخصة مع الخطوط في <span dir="ltr">fonts/</span>.</p></article>
    <article class="card source-card"><h3>مادة موجة القرآن التحريرية (من إعدادنا)</h3>
      <p class="lic">مادة تعليمية مبسطة ليست مرجعًا شرعيًا، ولم تراجعها جهة شرعية متخصصة بعد.</p>
      <p>أدعية القرآن (${arNum(DUA_UNIQUE)} دعاءً بعد دمج المديات المتداخلة، من ٨٦ مدى في ${arNum(DUAS.length)} بطاقة تصنيف عبر
        ٨ تصنيفات، وعرض «الكل» بلا تكرار ولا تداخل): استخراج مرشحات آلي من نص Tanzil نفسه ثم مراجعة يدوية
        وتصنيف تحريري — لا مصدر خارجي. قصص القرآن (${arNum(STORIES.length)} قصة مكتملة من هدف ٤٩):
        ملخصات مكتوبة من جديد عندنا ومراجعة مقابل آياتها، بلا صور أنبياء أو ملائكة أو صحابة.
        التجويد (${arNum(TAJWEED.length)} درسًا، أمثلته الـ٤٢ مفحوصة آليًا بوجود اللفظ المقتبس
        في آيته): مكتوب من جديد بالرجوع لما استقر في كتب التجويد
        دون نقل عبارات معاصر؛ <b>تلوين أحكام التجويد داخل المصحف غير مفعّل</b> لغياب مصدر بيانات
        تلوين موثق الرخصة تحققنا منه. القراءات: ${arNum(QIRAAT_VARIANTS.length)} فرقًا جمعناه يدويًا
        من كتب التراث (الشاطبية وشراحها والنشر لابن الجزري)، لكل فرق مصدره وحالة مراجعته
        في بطاقته، وبعضها لقراء خارج السبعة معلنًا، ولم يراجعه متخصص قراءات بعد،
        ولا ندعي سبع قراءات كاملة. الاستكشاف: ${arNum(TOPICS.length)} موضوعًا و${arNum(TOPIC_LINKS)}
        ربط آية–موضوع (نواة يدوية وتوسعة بعلامات لفظية مشددة من النص نفسه؛ عينات عشوائية ١٠٠ ربط ببذور موثقة قرأناها آية آية: ٨٩–٩٤ واضحة الدلالة والباقي حدّية في الغالب، ولا ندعي نسبة أعلى مما أثبتته العينات). معاني أوسع لكل كلمة غير متاحة:
        لا مصدر مرخّص موثق عندنا، فبقي غريب Quranpedia بتغطيته المعلنة.
        بيانات الصفحات والأجزاء والأحزاب والأرباع وترتيب النزول من ملف بيانات Tanzil (CC BY).</p></article>
    <article class="card source-card"><h3>المتشابهات والبحث</h3>
      <p>مجموعات المتشابهات وفهرس البحث المطبَّع بناء آلي حتمي على النص المفتوح مع مراجعة،
        ودرجة التشابه رقم تقريبي لا حكم. قواعد التمييز إن ظهرت فمادة تعليمية من صياغتنا.</p></article>
    ${prov ? `<h2>سجل نسب البيانات (provenance.json)</h2>
      ${provEntries.length ? provEntries.map((e) => `<div class="card source-card">
        <h3>${esc(e.name || e.file || e.title || e['اسم'] || 'مصدر')}</h3>
        <pre dir="ltr" style="white-space:pre-wrap;font-size:.85rem">${esc(JSON.stringify(e, null, 1))}</pre></div>`).join('')
        : `<div class="card"><pre dir="ltr" style="white-space:pre-wrap;font-size:.85rem">${esc(JSON.stringify(prov, null, 1).slice(0, 6000))}</pre></div>`}`
      : `<p class="muted">ملف سجل النسب <span dir="ltr">data/provenance.json</span> لم يصل بعد؛
          سيُعرض هنا ببصماته وأحجامه عند اكتمال بناء البيانات.</p>`}
    <h2>الإبلاغ عن خطأ</h2>
    <div class="card"><p>وجدت خطأ في نص أو تفسير أو ربط؟ انسخ قالب البلاغ واملأه وأرسله لصاحب المشروع؛
      كل بلاغ يصل لقائمة مراجعة موثقة.</p>
      <div class="form-grid">
        <div><label for="errRef">الموضع (سورة:آية)</label><input id="errRef" type="text" placeholder="2:255"></div>
        <div><label for="errWhat">وصف الخطأ</label><input id="errWhat" type="text" placeholder="ما الخطأ وما الصواب عندك؟"></div>
        <button class="btn primary" id="errCopy" type="button">نسخ قالب البلاغ</button>
      </div></div>
    <p class="muted small">لا حسابات ولا إعلانات ولا تتبع في هذا التطبيق؛ بياناتك على جهازك وحدك.</p>`;
  $('#errCopy').addEventListener('click', () => {
    const text = `بلاغ خطأ — مدارات القرآن\nالموضع: ${$('#errRef').value || '—'}\nالوصف: ${$('#errWhat').value || '—'}\nالتاريخ: ${new Date().toISOString()}`;
    navigator.clipboard?.writeText(text).then(() => toast('نُسخ قالب البلاغ'))
      .catch(() => toast('تعذّر النسخ في هذا المتصفح'));
  });
}

/* ---------- التوجيه والتشغيل ---------- */
function router() {
  const hash = location.hash || '#/';
  const [path, qs] = hash.slice(2).split('?');
  const parts = path.split('/').filter(Boolean);
  const params = new URLSearchParams(qs || '');
  window.scrollTo({ top: 0 });
  app.classList.remove('view-enter'); void app.offsetWidth; app.classList.add('view-enter');
  const route = parts[0] || '';
  if (route === '') viewHome();
  else if (route === 'surahs') viewSurahs();
  else if (route === 'read') viewRead(parts[1], parts[2]);
  else if (route === 'tafsir') viewTafsir(parts[1], parts[2], params.get('slug') || undefined, params);
  else if (['page', 'juz', 'hizb', 'rub'].includes(route)) viewUnit(route, parts[1]);
  else if (route === 'duas') viewDuas(params);
  else if (route === 'stories') viewStories(parts[1]);
  else if (route === 'tajweed') viewTajweed(parts[1]);
  else if (route === 'qiraat') viewQiraat(params);
  else if (route === 'explore') viewExplore(params);
  else if (route === 'lexicon') viewLexicon(params);
  else if (route === 'mutashabihat') viewMutashabihat(params);
  else if (route === 'search') viewSearch(params);
  else if (route === 'hifz') viewHifz();
  else if (route === 'marks') viewMarks();
  else if (route === 'sources') viewSources();
  else viewHome();
}
window.addEventListener('hashchange', router);

$('#themeToggle').addEventListener('click', () => {
  const cur = document.documentElement.dataset.theme ||
    (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  store.data.settings.theme = next; store.save();
  toast(next === 'dark' ? 'الوضع الداكن' : 'الوضع الفاتح');
});
const setOffline = () => { $('#offlineBadge').hidden = navigator.onLine; };
window.addEventListener('online', setOffline);
window.addEventListener('offline', setOffline);
setOffline();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () =>
    navigator.serviceWorker.register('sw.js').catch(() => { /* يعمل دون أوفلاين */ }));
}
router();
/* تسخين فهرس البحث في الخمول حتى لا يدفع أول بحث بارد ثمن تحميله */
(window.requestIdleCallback || ((f) => setTimeout(f, 1500)))(() => { loadQuran().then(() => loadSearchIdx()).catch(() => {}); });
