/* مدارات القرآن — واجهة PWA عربية RTL، فانيلا JS دون إطار ودون خطوة بناء.
   عقد البيانات المستهلَك من data/ (يبنيه Agent البيانات بالتوازي):
   quran.json {surahs:[{n,name,ayahCount,revelation,page,juz}], ayahs:[{s,a,g,t,simple,page,juz,hizb,sajda}]}
   words.json صرف QAC مدمج + فهرس جذور {root:{count,positions}}
   tafsir-{slug}.json خريطة verse_key->نص | mutashabihat.json مجموعات {verses[],score,diffs,rule?}
   search-index.json نص مطبَّع لكل آية + فهرس جذور مطبَّعة | provenance.json مصادر ورخص وبصمات وأحجام
   كل قارئ بيانات دفاعي: يقبل الصيغ القريبة من العقد ويعلن الغياب بهدوء بدل الانهيار. */
import { fsrs, createEmptyCard, Rating, generatorParameters } from './vendor/ts-fsrs/index.mjs';

const $ = (s, r = document) => r.querySelector(s);
const app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const arNum = (n) => Number(n).toLocaleString('ar-EG');
const key = (s, a) => `${s}:${a}`;

/* ---------- التخزين المحلي (على الجهاز فقط) ---------- */
const STORE_KEY = 'madarat-quran-v1';
const store = (() => {
  let data = { bookmarks: [], notes: {}, last: null, cards: [], reviewLog: [],
               settings: { theme: '', fontScale: 1, retention: 0.9 } };
  try { Object.assign(data, JSON.parse(localStorage.getItem(STORE_KEY) || '{}')); } catch { /* بداية نظيفة */ }
  data.settings = { theme: '', fontScale: 1, retention: 0.9, ...(data.settings || {}) };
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
             words: null, meanings: null, muta: null, searchIdx: null, provenance: null, tafsirs: new Map() };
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
      raw.ayahs.forEach((t, gi) => { const v = order[gi]; if (v) put(v.s, v.a, t); });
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

/* ---------- الصوت: بث AlQuran Cloud آية-بآية، دون تنزيل أو إعادة توزيع ---------- */
const RECITER = { id: 'ar.alafasy', name: 'مشاري راشد العفاسي' }; // قارئ افتراضي محسوم بقرار وكيل القرار 2026-12-31
const audio = { el: new Audio(), current: null };
audio.el.preload = 'none';
function playAyah(s, a) {
  const v = ayahOf(s, a);
  if (!v?.g) { toast('رقم الآية العالمي غير متاح في البيانات بعد'); return; }
  if (!navigator.onLine) { toast('التلاوة تحتاج اتصالًا؛ القراءة والحفظ يعملان دون اتصال'); return; }
  audio.current = { s, a };
  audio.el.src = `https://cdn.islamic.network/quran/audio/128/${RECITER.id}/${v.g}.mp3`;
  audio.el.play().then(() => {
    $('#audiobar').hidden = false;
    $('#audioLabel').textContent = `تلاوة ${verseRef(s, a)} — ${RECITER.name}`;
    $('#audioToggle').textContent = 'إيقاف مؤقت';
    document.querySelectorAll('.ayah.playing').forEach((e) => e.classList.remove('playing'));
    document.querySelector(`.ayah[data-s="${s}"][data-a="${a}"]`)?.classList.add('playing');
  }).catch(() => toast('تعذّر تشغيل التلاوة الآن؛ تحقق من الاتصال'));
}
audio.el.addEventListener('ended', () => {
  document.querySelectorAll('.ayah.playing').forEach((e) => e.classList.remove('playing'));
  $('#audiobar').hidden = true; audio.current = null;
});
audio.el.addEventListener('error', () => {
  if (audio.current) toast('انقطع بث التلاوة؛ القراءة لم تتأثر');
  $('#audiobar').hidden = true; audio.current = null;
});
$('#audioToggle').addEventListener('click', () => {
  if (audio.el.paused) { audio.el.play(); $('#audioToggle').textContent = 'إيقاف مؤقت'; }
  else { audio.el.pause(); $('#audioToggle').textContent = 'استئناف'; }
});
$('#audioStop').addEventListener('click', () => {
  audio.el.pause(); audio.el.removeAttribute('src'); audio.current = null;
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
const SECTIONS = [
  ['#/surahs', '☰', 'المصحف', 'قراءة متدفقة بعلامات الآيات وأفعال لكل آية'],
  ['#/tafsir/1/1', '۞', 'التفسير', 'تفسيران عاملان بتبويبات، الآية ثابتة أعلى'],
  ['#/lexicon', 'ج', 'المعجم', 'بحث بالجذر أو الكلمة وكل مواضع الورود'],
  ['#/mutashabihat', '≋', 'المتشابهات', 'مقارنة الآيات المتقاربة وإبراز الفروق'],
  ['#/hifz', '↻', 'الحفظ', 'تكرار متباعد FSRS وإخفاء تدريجي وتقدم'],
  ['#/search', '⌕', 'البحث', 'بحث موحد دون تشكيل أو اختلاف همزات'],
  ['#/marks', '⚑', 'علاماتي', 'علامات وملاحظات على جهازك مع تصدير واستيراد'],
  ['#/sources', '§', 'المصادر والمنهجية', 'كل مصدر برخصته ووسيلة إبلاغ عن خطأ'],
];
async function viewHome() {
  setNav('home');
  const last = store.data.last;
  const due = store.data.cards.filter((c) => !c.suspended && new Date(c.fsrs.due) <= new Date()).length;
  app.innerHTML = `
    <section class="hero">
      <svg class="orbits" viewBox="0 0 200 200" aria-hidden="true">
        <g fill="none" stroke="var(--gold)" stroke-width="1.2">
          <circle cx="100" cy="100" r="92" opacity=".45"/><circle cx="100" cy="100" r="64"/>
          <circle cx="100" cy="100" r="36" opacity=".7"/></g>
        <circle cx="164" cy="100" r="6" fill="var(--gold)"/><circle cx="100" cy="100" r="9" fill="var(--emerald)"/>
      </svg>
      <h1>مدارات القرآن</h1>
      <p>النص في المركز، وكل قسم مدار حول الآية: تفسيرها وكلماتها ومتشابهاتها وحفظها.
         مادة تعليمية مجانية، بلا حساب ولا إعلانات، وبياناتك على جهازك.</p>
      <form class="searchbar" id="homeSearch" role="search">
        <label class="sr-only" for="homeQ" style="position:absolute;left:-9999px">ابحث في القرآن</label>
        <input id="homeQ" type="search" placeholder="ابحث بكلمة أو عبارة أو جذر أو اسم سورة…" autocomplete="off">
        <button class="btn primary" type="submit">بحث</button>
      </form>
    </section>
    ${last ? `<div class="continue-card"><div><b>واصل من حيث توقفت</b>
      <div class="muted" id="continueRef">سورة ${arNum(last.s)}، الآية ${arNum(last.a)}</div></div>
      <a class="btn primary" href="#/read/${last.s}/${last.a}">متابعة القراءة</a></div>` : ''}
    ${due ? `<div class="continue-card"><div><b>بطاقات حفظ مستحقة اليوم</b>
      <div class="muted">${arNum(due)} بطاقة بانتظار المراجعة</div></div>
      <a class="btn gold" href="#/hifz">ابدأ الجلسة</a></div>` : ''}
    <h2>أقسام النواة</h2>
    <div class="grid">${SECTIONS.map(([href, ico, name, desc]) =>
      `<a class="section-card" href="${href}"><span class="ico" aria-hidden="true">${ico}</span>
       <b>${name}</b><span>${desc}</span></a>`).join('')}</div>
    <p class="notice">يعمل التطبيق دون اتصال بعد أول تحميل (عدا بث التلاوة).
      نص المصحف من Tanzil حرفيًا برخصة CC BY 3.0 — التفاصيل في
      <a href="#/sources">المصادر والمنهجية</a>.</p>`;
  $('#homeSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('#homeQ').value.trim();
    if (q) location.hash = `#/search?q=${encodeURIComponent(q)}`;
  });
  if (last && await loadQuran()) {
    const el = $('#continueRef');
    if (el) el.textContent = `سورة ${verseRef(last.s, last.a)}`;
  }
}

/* ---------- فهرس السور ---------- */
async function viewSurahs() {
  setNav('surahs');
  app.innerHTML = loadingHTML;
  if (!await loadQuran()) { app.innerHTML = `<h1>المصحف</h1>` + noDataHTML('بيانات المصحف'); return; }
  const surahs = [...DB.surahMap.values()].sort((x, y) => x.n - y.n);
  app.innerHTML = `<h1>فهرس السور</h1>
    <input type="search" id="surahFilter" placeholder="صفِّ باسم السورة أو رقمها…" aria-label="تصفية السور">
    <div class="surah-list" id="surahList"></div>`;
  const render = (q = '') => {
    const nq = normalize(q);
    const list = surahs.filter((s) => !nq || normalize(s.name).includes(nq) || String(s.n) === q.trim());
    $('#surahList').innerHTML = list.length ? list.map((s) => `
      <a class="surah-item" href="#/read/${s.n}">
        <span class="surah-num">${arNum(s.n)}</span>
        <span><b>${esc(s.name)}</b>
        <span>${esc(s.revelation || '')} · ${arNum(s.ayahCount ?? DB.bySurah.get(+s.n)?.length ?? 0)} آية
        ${s.page ? `· صفحة ${arNum(s.page)}` : ''}${s.juz ? `· جزء ${arNum(s.juz)}` : ''}</span></span>
      </a>`).join('') : `<div class="empty">لا سورة تطابق «${esc(q)}»</div>`;
  };
  render();
  $('#surahFilter').addEventListener('input', (e) => render(e.target.value));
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
    </div>
    ${basmala ? `<p class="basmala" aria-hidden="true">${esc(basmala)}</p>` : ''}
    <div class="mushaf quran-text" id="mushaf">${(() => {
      /* عرض افتراضي بمقاطع: content-visibility يؤجل رسم ما خارج الشاشة */
      const chunks = [];
      for (let i = 0; i < verses.length; i += 10)
        chunks.push(`<p class="chunk">${verses.slice(i, i + 10).map((v) =>
          `<span class="ayah" role="button" tabindex="0" data-s="${v.s}" data-a="${v.a}"
             aria-label="سورة ${esc(meta.name)} الآية ${arNum(v.a)} — اضغط لأفعال الآية">${esc(v.t)}${v.sajda ? ' <span class="sajda" title="موضع سجدة">۩</span>' : ''} <span class="end">﴿${arNum(v.a)}﴾</span></span>`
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
  mushaf.addEventListener('click', (e) => { const el = e.target.closest('.ayah'); if (el) open(el); });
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
  if (focusA) {
    store.data.last = { s, a: +focusA, ts: Date.now() }; store.save();
    const el = mushaf.querySelector(`.ayah[data-a="${focusA}"]`);
    if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('playing');
      setTimeout(() => el.classList.remove('playing'), 2600); }
  }
}

/* ---------- التفسير ---------- */
async function viewTafsir(s, a, slug) {
  setNav('surahs');
  app.innerHTML = loadingHTML;
  if (!await loadQuran()) { app.innerHTML = `<h1>التفسير</h1>` + noDataHTML('بيانات المصحف'); return; }
  s = Math.min(114, Math.max(1, +s || 1));
  const count = DB.bySurah.get(s)?.length || 1;
  a = Math.min(count, Math.max(1, +a || 1));
  const list = await loadTafsirs(slug, s);
  const active = list.find((t) => t.slug === slug && t.map) || list.find((t) => t.map) || list[0];
  const text = active?.map ? tafsirText(active, s, a) : null;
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
    </article>` : noDataHTML('بيانات التفسير')}
    <div class="toolbar spread">
      ${prev ? `<a class="btn" href="${prev}">الآية السابقة</a>` : '<span></span>'}
      <button class="btn" id="tafsirListen" type="button">استماع للآية</button>
      ${next ? `<a class="btn primary" href="${next}">الآية التالية</a>` : ''}
    </div>`;
  app.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () =>
    viewTafsir(s, a, b.dataset.slug)));
  $('#tafsirListen')?.addEventListener('click', () => playAyah(s, a));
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
    body = `<h2>أكثر الجذور ورودًا</h2><div class="row">${top.map((r) =>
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
  const shown = list.slice(0, 40);
  app.innerHTML = `<h1>المتشابهات</h1>
    <p class="muted">آيات متقاربة الألفاظ جنبًا إلى جنب، والفروق مبرزة لونًا ونصًا حتى لا يُعتمد على اللون وحده.
      تنبيه منهج: المجموعات مكونات متصلة، فقد يكون زوج داخل مجموعة ضعيف التشابه والرابط عبر وسيط
      (٣٠١ زوج بدرجة أقل من ٠٫٤٥، و١٦ مجموعة عبارتها المشتركة أقصر من ٤ كلمات) — معلن لا مخفي.</p>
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
      النتائج مصنفة: سور، آيات، جذور.</p>`}</div>`;
  $('#uniSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('#uniQ').value.trim();
    if (v) location.hash = `#/search?q=${encodeURIComponent(v)}`;
  });
  if (!q) return;
  const t0 = performance.now();
  await loadQuran();
  const [idx, words] = await Promise.all([loadSearchIdx(), loadWords()]);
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
  if (words) {
    const rootHits = [...words.roots.values()]
      .filter((r) => normalize(r.root).replace(/\s/g, '') === nq.replace(/\s/g, '') ||
                     normalize(r.root).includes(nq))
      .sort((x, y) => y.count - x.count).slice(0, 20);
    if (rootHits.length) html += `<h2>جذور (${arNum(rootHits.length)})</h2><div class="row">` +
      rootHits.map((r) => `<a class="chip gold" href="#/lexicon?q=${encodeURIComponent(r.root)}"
        style="padding:.45rem .9rem">${esc(r.root)} · ${arNum(r.count)} موضعًا</a>`).join('') + `</div>`;
  }
  const ms = Math.max(1, Math.round(performance.now() - t0));
  out.innerHTML = (html || `<div class="empty">لا نتائج لـ«${esc(q)}». جرّب كلمة واحدة دون تشكيل.</div>`) +
    `<p class="muted small">بحث محلي على جهازك في ${arNum(ms)} مللي ثانية${idx ? ' بفهرس البحث المطبَّع' : ' (فهرس البحث لم يصل بعد؛ بُني التطبيع محليًا من النص الإملائي)'}.</p>`;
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
    <h2>بطاقاتي (${arNum(cards.length)})</h2>
    <div id="cardList">${cards.length ? cards.map((c) => `
      <div class="card-item"><div><b>${esc(surahName(c.s))} ${arNum(c.from)}${c.to > c.from ? '–' + arNum(c.to) : ''}</b>
        <div class="muted small">${c.suspended ? 'موقوفة مؤقتًا' : `الاستحقاق: ${intervalLabel(c.fsrs.due)}`}
        · مراجعات ${arNum(c.fsrs.reps || 0)} · إخفاقات ${arNum(c.fsrs.lapses || 0)}</div></div>
        <div class="row">
          <a class="btn small" href="#/read/${c.s}/${c.from}">قراءة</a>
          <button class="btn small" data-card-toggle="${c.id}" type="button">${c.suspended ? 'استئناف' : 'إيقاف مؤقت'}</button>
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
  $('#cardList').addEventListener('click', (e) => {
    const del = e.target.closest('[data-card-del]')?.dataset.cardDel;
    const tog = e.target.closest('[data-card-toggle]')?.dataset.cardToggle;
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
  const verses = [];
  for (let a = card.from; a <= card.to; a++) verses.push(ayahOf(card.s, a));
  const firstWords = (verses[0]?.t || '').split(/\s+/).slice(0, 4).join(' ');
  const render = () => {
    const shown = verses.map((v, i) => {
      if (!v) return '';
      if (i < session.reveal) return `<span>${esc(v.t)} <span class="end" style="color:var(--gold-text)">﴿${arNum(v.a)}﴾</span></span>`;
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
          <button class="btn" id="reviewListen" type="button">تلقين صوتي للآية الأولى</button>
        </div>${rates}
      </div>
      <p class="center"><button class="btn small" id="reviewEnd" type="button">إنهاء الجلسة والعودة</button></p>`;
    $('#revealBtn')?.addEventListener('click', () => { session.reveal++; render(); });
    $('#revealAll')?.addEventListener('click', () => { session.reveal = verses.length; render(); });
    $('#reviewListen')?.addEventListener('click', () => playAyah(card.s, card.from));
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
        settings: { theme: '', fontScale: 1, retention: 0.9, ...(data.settings || {}) } });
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
  const route = parts[0] || '';
  if (route === '') viewHome();
  else if (route === 'surahs') viewSurahs();
  else if (route === 'read') viewRead(parts[1], parts[2]);
  else if (route === 'tafsir') viewTafsir(parts[1], parts[2]);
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
