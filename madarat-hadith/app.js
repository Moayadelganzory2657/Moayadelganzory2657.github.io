'use strict';
/* مدارات الحديث — أذكار مُسلَّمة من open-hadith-data المرخص (04 §4.6)، لا استخراج خام */
const $ = (s, el) => (el || document).querySelector(s);
const app = $('#main');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num = n => Number(n).toLocaleString('ar-EG');
const BOOKS = [
  {id:'bukhari', title:'صحيح البخاري', short:'البخاري'},
  {id:'muslim', title:'صحيح مسلم', short:'مسلم'},
  {id:'abudawud', title:'سنن أبي داود', short:'أبو داود'},
  {id:'tirmidhi', title:'جامع الترمذي', short:'الترمذي'},
  {id:'nasai', title:'سنن النسائي', short:'النسائي'},
  {id:'ibnmajah', title:'سنن ابن ماجه', short:'ابن ماجه'},
];
const bookById = id => BOOKS.find(b => b.id === id);
function norm(s){
  return (s||'').replace(/[\u064b-\u0652\u0670\u0640]/g,'').replace(/[أإآٱ]/g,'ا')
    .replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[^\u0621-\u064A0-9\s]/g,' ').replace(/\s+/g,' ').trim();
}
const cache = {};
async function loadData(name){
  if (cache[name]) return cache[name];
  const r = await fetch('data/' + name + '.json.gz.b64');
  if (!r.ok) throw new Error('تعذر تحميل ' + name);
  const b64 = (await r.text()).trim();
  const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const stream = new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'));
  const text = await new Response(stream).text();
  cache[name] = JSON.parse(text);
  return cache[name];
}
let META = null, NARR = null;
async function meta(){ if(!META) META = await loadData('meta'); return META; }
async function narrators(){ if(!NARR) NARR = await loadData('narrators'); return NARR; }
function foot(){
  return `<footer class="app-foot">مدارات الحديث — مجاني تعليمي. البيانات: مشروع
  <span dir="ltr">open-hadith-data</span> (بياناته CC BY 4.0، نصوص الأحاديث تراث ملك عام) وتراجم تقريب التهذيب.
  <a href="#/sources">المصادر والمنهجية وحدود الدقة</a></footer>`;
}
function loading(){ app.innerHTML = '<p class="muted center">جارٍ التحميل…</p>'; }
function fail(e){ app.innerHTML = `<div class="notice">حدث خطأ: ${esc(e.message)} — تحقق من الاتصال ثم أعد المحاولة.</div>`; }

/* ---------- الرئيسية ---------- */
async function viewHome(){
  const m = await meta();
  const orbits = `<svg class="orbits" viewBox="0 0 300 300" aria-hidden="true">
    ${[55,95,135].map(r=>`<circle cx="150" cy="150" r="${r}" fill="none" stroke="var(--gold)" stroke-width="1.2" stroke-dasharray="3 6"/>`).join('')}
    <circle cx="150" cy="150" r="16" fill="var(--emerald)"/>
    ${[0,60,120,180,240,300].map((a,i)=>{const r=[55,95,135][i%3],x=150+r*Math.cos(a*Math.PI/180),y=150+r*Math.sin(a*Math.PI/180);
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7" fill="var(--gold)"/>`}).join('')}
  </svg>`;
  app.innerHTML = `
  <section class="hero">${orbits}
    <h1>مدارات الحديث</h1>
    <p>الكتب الستة بأسانيدها المرئية وشبكة رواتها: تصفّح، ابحث في المتن والراوي،
    وتتبّع السند حلقةً حلقة حتى الصحابي، مع ترجمة كل راوٍ من تقريب التهذيب.</p>
    <form id="home-search" class="row" role="search">
      <input type="search" id="home-q" placeholder="ابحث في متن حديث أو اسم راوٍ…" aria-label="بحث" style="flex:1;min-width:220px">
      <button class="btn primary" type="submit">بحث</button>
    </form>
  </section>
  <div class="stats">
    <div class="stat"><b>${num(m.hadiths)}</b>حديثًا في الكتب الستة</div>
    <div class="stat"><b>${num(m.mentions)}</b>ذكر راوٍ في الأسانيد</div>
    <div class="stat"><b>${num(m.narrators_mentioned)}</b>راويًا مذكورًا في الأسانيد</div>
    <div class="stat"><b>${num(m.edges)}</b>علاقة شيخ–تلميذ</div>
  </div>
  <div class="notice"><strong>حدّ الدقة معلن:</strong> هويات الرواة هنا تعيين المصدر المرخّص كما هو،
  لا محركًا من عندنا: اتفق تعيين المصدر مع الهوية اليدوية في 87.94% من أذكار عينة تأكيد بمراجعة شاملة،
  وغير المحسوم في البيانات كلها 786 ذكرًا (0.39%) موسوم «غير محسوم».
  <a href="#/sources">التفاصيل والأرقام وحدودها</a></div>
  <h2>الكتب الستة</h2>
  <div class="grid">
    ${m.books.map(b=>`<a class="card book-card" href="#/book/${b.id}">
      <h3>${esc(b.title)}</h3>
      <span class="chip">${num(b.count)} حديثًا</span> <span class="chip">${num(b.kutub)} كتابًا</span>
      ${b.gradings?`<span class="chip gold">${num(b.gradings)} حكمًا للترمذي</span>`:'<span class="chip">لا أحكام متاحة مرخّصة</span>'}
    </a>`).join('')}
  </div>
  <h2>استكشف</h2>
  <div class="row">
    <a class="btn" href="#/narrators">◉ الرواة وتراجمهم</a>
    <a class="btn" href="#/network">✦ شبكة الرواة</a>
    <a class="btn" href="#/search">⌕ البحث الموحّد</a>
    <a class="btn" href="../madarat-quran/">مدارات القرآن ↗</a>
  </div>${foot()}`;
  $('#home-search').addEventListener('submit', e => {
    e.preventDefault();
    location.hash = '#/search?q=' + encodeURIComponent($('#home-q').value.trim());
  });
}

/* ---------- الكتب ---------- */
async function viewBooks(){
  const m = await meta();
  app.innerHTML = `<h1>الكتب الستة</h1>
  <p class="muted">مجموعها ${num(m.hadiths)} حديثًا و${num(m.mentions)} ذكر راوٍ، منها ${num(m.unresolved)} ذكرًا غير محسوم الهوية موسومًا كما هو.</p>
  <div class="grid">${m.books.map(b=>`<a class="card book-card" href="#/book/${b.id}">
    <h3>${esc(b.title)}</h3>
    <p class="muted small">${num(b.count)} حديثًا · ${num(b.kutub)} كتابًا · ${num(b.mentions)} ذكر راوٍ · غير محسوم ${num(b.unresolved)}</p>
    ${b.gradings?`<span class="chip gold">أحكام الترمذي: ${num(b.gradings)}</span>`:'<span class="chip">لا أحكام متاحة مرخّصة</span>'}
  </a>`).join('')}</div>${foot()}`;
}

const PAGE = 40;
async function viewBook(id, params){
  const book = bookById(id); if (!book) return viewBooks();
  const data = await loadData('book-' + id);
  const kitab = params.get('kitab'), page = Math.max(1, parseInt(params.get('page') || '1', 10));
  const kutubMap = new Map(data.kutub);
  let rows = data.hadiths;
  if (kitab) rows = rows.filter(h => String(h[1]) === kitab);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const slice = rows.slice((page-1)*PAGE, page*PAGE);
  app.innerHTML = `<p><a href="#/books">الكتب الستة</a> ←</p>
  <h1>${esc(book.title)}</h1>
  <p class="muted">${num(data.hadiths.length)} حديثًا${kitab ? ` · ${esc(kutubMap.get(Number(kitab)) || '')}: ${num(rows.length)} حديثًا` : ''}</p>
  <label class="small muted" for="kitab-sel">تصفية بكتاب</label>
  <select id="kitab-sel"><option value="">كل الكتب (${num(data.kutub.length)})</option>
    ${data.kutub.map(([n,t])=>`<option value="${n}" ${String(n)===kitab?'selected':''}>${esc(t||('كتاب '+n))}</option>`).join('')}
  </select>
  <div style="margin-top:1rem">
  ${slice.map(h=>`<a class="list-item" href="#/hadith/${id}/${encodeURIComponent(h[10])}">
    <span class="chip">${esc(book.short)} ${h[0]!=null?num(h[0]):esc(h[10])}</span>
    ${h[2]?`<span class="chip">${esc(h[2])}</span>`:''}
    <div class="taraf">${esc(h[9] || h[4].slice(0,120))}…</div>
    <span class="muted small">${num(h[6].length)} راويًا في السند${h[6].some(n=>!n[1])?' · فيه غير محسوم':''}</span>
  </a>`).join('') || '<div class="empty">لا أحاديث هنا.</div>'}
  </div>
  <div class="pager">
    ${page>1?`<a class="btn small" href="#/book/${id}?${kitab?'kitab='+kitab+'&':''}page=${page-1}">السابق</a>`:''}
    <span class="muted">صفحة ${num(page)} من ${num(pages)}</span>
    ${page<pages?`<a class="btn small" href="#/book/${id}?${kitab?'kitab='+kitab+'&':''}page=${page+1}">التالي</a>`:''}
  </div>${foot()}`;
  $('#kitab-sel').addEventListener('change', e => {
    location.hash = '#/book/' + id + (e.target.value ? '?kitab=' + e.target.value : '');
  });
}

/* ---------- صفحة الحديث ---------- */
async function viewHadith(id, number){
  const book = bookById(id); if (!book) return viewBooks();
  const [data, narr] = await Promise.all([loadData('book-' + id), narrators()]);
  const h = data.hadiths.find(x => String(x[10]) === decodeURIComponent(String(number)));
  if (!h) { app.innerHTML = `<div class="empty">لم يُعثر على الحديث ${esc(number)} في ${esc(book.title)}.</div>`; return; }
  const kutubMap = new Map(data.kutub);
  const chain = h[6].map(([name, key], i) => {
    if (!key) return `<li class="unresolved"><span class="narr-name">${esc(name)}</span>
      <span class="chip danger">غير محسوم</span>
      <div class="muted small">لم تُحسم هوية هذا الذكر في المصدر، فيُعرض كما ورد ولا يُخمَّن.</div></li>`;
    const n = narr[String(key)] || {};
    return `<li><a class="narr-name" href="#/narrator/${key}">${esc(name)}</a>
      ${n.sahabi?'<span class="chip gold">صحابي</span>':''}
      ${n.grade?`<span class="chip">${esc(n.grade)}</span>`:''}
      ${n.tabaqa?`<span class="chip">الطبقة ${num(n.tabaqa)}</span>`:''}
      ${n.death?`<span class="chip">ت ${num(n.death)}هـ</span>`:''}
      ${n.name && norm(n.name)!==norm(name)?`<div class="muted small">المعجم: ${esc(n.name)}</div>`:''}
    </li>`;
  }).join('');
  app.innerHTML = `<p><a href="#/book/${id}">${esc(book.title)}</a> ← حديث ${h[0]!=null?num(h[0]):esc(h[10])}</p>
  <h1>${esc(book.title)} — ${h[0]!=null?num(h[0]):esc(h[10])}</h1>
  <p class="row"><span class="chip">${esc(kutubMap.get(h[1]) || '')}</span>
  ${h[2]?`<span class="chip">${esc(h[2])}</span>`:''}</p>
  <section class="card"><h2>المتن</h2>
    <p class="hadith-text">${esc(h[4] || '— لا متن منفصل في المصدر لهذا السجل؛ النص الكامل أسفله —')}</p>
    ${h[7].length?`<p>${h[7].map(([by,t])=>`<span class="chip gold">حكم منسوب إلى ${esc(by)}: ${esc(t)}</span>`).join(' ')}</p>
    <p class="muted small">حكم الترمذي في جامعه، منسوبًا لقائله لا حكمًا بصوت التطبيق.</p>`
    :'<p class="muted small">لا حكم متاحًا لهذا الحديث في المصدر المرخّص (الأحكام الحديثة/المجهولة المصدر مستبعدة رخصةً).</p>'}
  </section>
  <section class="card"><h2>السند — ${num(h[6].length)} حلقة</h2>
    <p class="muted small">من شيخ المصنّف إلى الصحابي. اضغط أي راوٍ لترجمته وشبكته.</p>
    ${h[6].length?`<ol class="chain">${chain}</ol>`:'<div class="empty">لا أذكار رواة مُسلَّمة لهذا السجل في المصدر.</div>'}
    <h3>نص السند كما ورد</h3><p class="hadith-text" style="font-size:1.2rem">${esc(h[3] || '—')}</p>
  </section>
  ${h[8].length?`<section class="card"><h2>روايات موازية في الستة</h2>
    <p class="row">${h[8].map(([sb,sn])=>`<a class="btn small" href="#/hadith/${sb}/${encodeURIComponent(sn)}">${esc(bookById(sb)?.short||sb)} ${esc(sn)}</a>`).join('')}</p>
    <p class="muted small">روابط التوازي من بيانات المشروع المرخصة${h[11]>h[8].length?` — يُعرض ${num(h[8].length)} من ${num(h[11])} رواية موازية في الستة`:''}.</p></section>`:''}
  <details class="card"><summary>النص الكامل كما في المصدر</summary>
    <p class="hadith-text" style="font-size:1.2rem">${esc(h[5])}</p></details>
  <p class="muted small">النص: ${esc(book.title)} من بيانات مشروع open-hadith-data (نص تراثي ملك عام، بنية السجل CC BY 4.0).</p>
  ${foot()}`;
}

/* ---------- البحث ---------- */
async function viewSearch(params){
  const q = params.get('q') || '';
  app.innerHTML = `<h1>البحث الموحّد</h1>
  <form id="search-form" class="row" role="search">
    <input type="search" id="search-q" value="${esc(q)}" placeholder="كلمات من المتن، أو اسم راوٍ، أو اسم كتاب…" aria-label="بحث" style="flex:1;min-width:220px">
    <button class="btn primary" type="submit">بحث</button>
  </form>
  <div id="search-out">${q ? '<p class="muted">جارٍ البحث…</p>' : '<p class="muted">ابحث بلا همزات أو تشكيل؛ التطبيع يوحّدها. مثال: «إنما الأعمال بالنيات» أو «سفيان الثوري».</p>'}</div>
  ${foot()}`;
  $('#search-form').addEventListener('submit', e => {
    e.preventDefault();
    location.hash = '#/search?q=' + encodeURIComponent($('#search-q').value.trim());
  });
  if (!q) return;
  const nq = norm(q), terms = nq.split(' ').filter(Boolean);
  const [p1, p2, p3, narr] = await Promise.all([loadData('search-index-1'), loadData('search-index-2'), loadData('search-index-3'), narrators()]);
  const index = p1.concat(p2, p3);
  const t0 = performance.now();
  const hits = [];
  for (const [bi, uid, number, text] of index) {
    if (terms.every(t => text.includes(t))) hits.push([bi, uid, number]);
    if (hits.length >= 500) break;
  }
  const narrAll = Object.entries(narr)
    .filter(([, n]) => terms.every(t => norm(n.name + ' ' + (n.kunya||'') + ' ' + n.forms.join(' ')).includes(t)))
    .sort((a,b) => b[1].mentions - a[1].mentions);
  const narrHits = narrAll.slice(0, 30);
  const bookHits = BOOKS.filter(b => terms.every(t => norm(b.title).includes(t)));
  const ms = Math.round(performance.now() - t0);
  // جلب أطراف الأحاديث الأولى للعرض
  const shown = hits.slice(0, 40);
  const bookData = {};
  for (const [bi] of shown) if (!bookData[bi]) bookData[bi] = await loadData('book-' + BOOKS[bi].id);
  $('#search-out').innerHTML = `
    <p class="muted">«${esc(q)}»: ${num(hits.length)}${hits.length>=500?'+':''} حديثًا · ${num(narrAll.length)} راويًا · ${num(bookHits.length)} كتابًا (${num(ms)}ms)</p>
    ${bookHits.length?`<h2>كتب</h2><p class="row">${bookHits.map(b=>`<a class="btn" href="#/book/${b.id}">${esc(b.title)}</a>`).join('')}</p>`:''}
    ${narrHits.length?`<h2>رواة</h2>${narrHits.map(([id,n])=>`<a class="list-item" href="#/narrator/${id}">
      <strong>${esc(n.name)}</strong> ${n.kunya?`<span class="chip">${esc(n.kunya)}</span>`:''}
      ${n.grade?`<span class="chip">${esc(n.grade)}</span>`:''}
      <span class="muted small">ذُكر ${num(n.mentions)} مرة</span></a>`).join('')}`:''}
    <h2>أحاديث</h2>
    ${shown.map(([bi, uid, number]) => {
      const h = bookData[bi].hadiths.find(x => x[10] === uid);
      return `<a class="list-item" href="#/hadith/${BOOKS[bi].id}/${encodeURIComponent(uid)}">
        <span class="chip">${esc(BOOKS[bi].short)} ${number!=null?num(number):esc(uid)}</span>
        <div class="taraf">${esc(h ? (h[9] || h[4].slice(0,120)) : '')}…</div></a>`;
    }).join('') || '<div class="empty">لا نتائج في المتون والأسانيد.</div>'}
    ${hits.length>40?`<p class="muted">يُعرض أول 40 من ${num(hits.length)}؛ ضيّق كلمات البحث.</p>`:''}`;
}

/* ---------- الرواة ---------- */
async function viewNarrators(params){
  const q = params.get('q') || '';
  const narr = await narrators();
  const nq = norm(q);
  let list = Object.entries(narr).filter(([,n]) => n.mentions > 0);
  if (nq) list = list.filter(([,n]) => norm(n.name+' '+(n.kunya||'')+' '+n.forms.join(' ')).includes(nq));
  list.sort((a,b) => b[1].mentions - a[1].mentions);
  const total = list.length;
  list = list.slice(0, 100);
  app.innerHTML = `<h1>الرواة</h1>
  <p class="muted">معجم تراجم تقريب التهذيب ${num((await meta()).taqrib_unique)} رقم تقريب فريدًا؛ والمذكورون فعلًا في أسانيد الستة ${num(total)} معرف راوٍ${q?' مطابقًا للبحث':''}.</p>
  <form id="narr-form" class="row" role="search">
    <input type="search" id="narr-q" value="${esc(q)}" placeholder="اسم راوٍ أو كنيته…" aria-label="بحث في الرواة" style="flex:1;min-width:220px">
    <button class="btn primary" type="submit">بحث</button>
  </form>
  <div style="margin-top:1rem">${list.map(([id,n])=>`<a class="list-item" href="#/narrator/${id}">
    <strong>${esc(n.name)}</strong>
    ${n.sahabi?'<span class="chip gold">صحابي</span>':''}
    ${n.grade?`<span class="chip">${esc(n.grade)}</span>`:''}
    ${n.tabaqa?`<span class="chip">الطبقة ${num(n.tabaqa)}</span>`:''}
    ${n.death?`<span class="chip">ت ${num(n.death)}هـ</span>`:''}
    <span class="muted small">ذُكر ${num(n.mentions)} · شيوخ ${num(n.nteachers)} · تلاميذ ${num(n.nstudents)}</span>
  </a>`).join('') || '<div class="empty">لا رواة مطابقين.</div>'}</div>
  ${total>100?`<p class="muted">يُعرض الأكثر ذكرًا (100 من ${num(total)})؛ ابحث بالاسم للوصول لغيرهم.</p>`:''}
  ${foot()}`;
  $('#narr-form').addEventListener('submit', e => {
    e.preventDefault();
    location.hash = '#/narrators?q=' + encodeURIComponent($('#narr-q').value.trim());
  });
}

async function viewNarrator(id){
  const [narr, refs] = await Promise.all([narrators(), loadData('narrator-refs')]);
  const n = narr[String(id)];
  if (!n) { app.innerHTML = '<div class="empty">راوٍ غير موجود في المعجم.</div>'; return; }
  const myRefs = refs[String(id)] || [];
  const chipList = arr => arr.map(([oid,c]) => {
    const o = narr[String(oid)]; if (!o) return '';
    return `<a class="btn small" href="#/narrator/${oid}">${esc(o.name)} <span class="muted">×${num(c)}</span></a>`;
  }).join(' ');
  app.innerHTML = `<p><a href="#/narrators">الرواة</a> ←</p>
  <h1>${esc(n.name)} ${n.sahabi?'<span class="chip gold">صحابي</span>':''}</h1>
  <section class="card"><dl class="kv">
    ${n.kunya?`<dt>الكنية</dt><dd>${esc(n.kunya)}</dd>`:''}
    ${n.grade?`<dt>الدرجة (التقريب)</dt><dd>${esc(n.grade)}</dd>`:''}
    ${n.tabaqa?`<dt>الطبقة</dt><dd>${num(n.tabaqa)}</dd>`:''}
    ${n.death?`<dt>سنة الوفاة</dt><dd>${num(n.death)}هـ</dd>`:'<dt>سنة الوفاة</dt><dd class="muted">غير مذكورة في المعجم</dd>'}
    <dt>ذُكر في أسانيد الستة</dt><dd>${num(n.mentions)} مرة</dd>
    <dt>شيوخه في الستة</dt><dd>${num(n.nteachers)}</dd>
    <dt>تلاميذه في الستة</dt><dd>${num(n.nstudents)}</dd>
    ${n.forms.length?`<dt>صيغ وروده</dt><dd>${n.forms.map(esc).join('، ')}</dd>`:''}
  </dl></section>
  ${n.bio?`<section class="card"><h2>ترجمته في تقريب التهذيب</h2>
    <p class="hadith-text" style="font-size:1.25rem">${esc(n.bio)}</p>
    <p class="muted small">النص: تقريب التهذيب لابن حجر (تراث ملك عام) عبر معجم open-hadith-data.</p></section>`:''}
  <p class="row"><a class="btn primary" href="#/network/${id}">✦ شبكته التفاعلية</a></p>
  ${n.teachers.length?`<section class="card"><h2>شيوخه (الأكثر رواية عنهم)</h2><p class="row">${chipList(n.teachers)}</p>${n.nteachers>n.teachers.length?`<p class="muted small">يُعرض ${num(n.teachers.length)} من ${num(n.nteachers)} شيخًا.</p>`:''}</section>`:''}
  ${n.students.length?`<section class="card"><h2>تلاميذه (الأكثر رواية عنه)</h2><p class="row">${chipList(n.students)}</p>${n.nstudents>n.students.length?`<p class="muted small">يُعرض ${num(n.students.length)} من ${num(n.nstudents)} تلميذًا.</p>`:''}</section>`:''}
  <section class="card"><h2>أحاديثه في الستة (${num(myRefs.length)})</h2>
    <p class="row">${myRefs.slice(0,60).map(([bi,uid,number])=>`<a class="btn small" href="#/hadith/${BOOKS[bi].id}/${encodeURIComponent(uid)}">${esc(BOOKS[bi].short)} ${number!=null?num(number):esc(uid)}</a>`).join(' ')}</p>
    ${myRefs.length>60?`<p class="muted small">يُعرض أول 60؛ الباقي عبر البحث باسمه.</p>`:''}
  </section>${foot()}`;
}

/* ---------- الشبكة ---------- */
async function viewNetwork(id){
  const narr = await narrators();
  if (!id) {
    const top = Object.entries(narr).sort((a,b)=>b[1].mentions-a[1].mentions).slice(0,12);
    app.innerHTML = `<h1>شبكة الرواة</h1>
    <p class="muted">اختر راويًا لترى شيوخه وتلاميذه حوله شبكةً تفاعلية، أو ابحث عنه.</p>
    <form id="net-form" class="row" role="search">
      <input type="search" id="net-q" placeholder="اسم راوٍ…" aria-label="بحث راوٍ للشبكة" style="flex:1;min-width:220px">
      <button class="btn primary" type="submit">بحث</button></form>
    <h2>الأكثر ذكرًا في الستة</h2>
    <p class="row">${top.map(([oid,n])=>`<a class="btn" href="#/network/${oid}">${esc(n.name)} <span class="muted">×${num(n.mentions)}</span></a>`).join('')}</p>
    ${foot()}`;
    $('#net-form').addEventListener('submit', e => {
      e.preventDefault();
      location.hash = '#/narrators?q=' + encodeURIComponent($('#net-q').value.trim());
    });
    return;
  }
  const center = narr[String(id)];
  if (!center) { app.innerHTML = '<div class="empty">راوٍ غير موجود.</div>'; return; }
  app.innerHTML = `<p><a href="#/narrator/${id}">${esc(center.name)}</a> ← الشبكة</p>
  <h1>شبكة ${esc(center.name)}</h1>
  <p class="muted">شيوخه في حلقة وتلاميذه في حلقة، وسمك الخط بعدد الروايات بينهما في الستة.
  اضغط أي عقدة للانتقال لشبكتها، واسحب للتحريك وعجلة الفأرة/القرص للتقريب.</p>
  <div id="net-wrap"><canvas id="net-canvas" aria-label="شبكة رواة تفاعلية حول ${esc(center.name)}"></canvas>
  <div class="net-legend">
    <span><span class="dot" style="background:#0E6B4F"></span>الراوي</span>
    <span><span class="dot" style="background:#B8862B"></span>شيوخه (${num(center.nteachers)})</span>
    <span><span class="dot" style="background:#4A7FA5"></span>تلاميذه (${num(center.nstudents)})</span>
    <span>تُعرض أقوى 24 علاقة في كل اتجاه</span>
  </div></div>
  <p class="row" style="margin-top:1rem"><a class="btn" href="#/narrator/${id}">ترجمته وأحاديثه</a></p>
  ${foot()}`;
  drawNetwork(id, narr);
}

function drawNetwork(centerId, narr){
  const canvas = $('#net-canvas'); if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const center = narr[String(centerId)];
  const nodes = [{id:String(centerId), name:center.name, kind:'center', x:0, y:0, r:26}];
  const edges = [];
  const add = (arr, kind, radius, offset) => {
    arr.slice(0,24).forEach(([oid,c], i, a) => {
      const o = narr[String(oid)]; if (!o) return;
      const ang = offset + (i / Math.max(a.length,1)) * Math.PI * 2;
      nodes.push({id:String(oid), name:o.name, kind, x:radius*Math.cos(ang), y:radius*Math.sin(ang),
                  r:Math.min(20, 9 + Math.sqrt(c)*1.6), count:c});
      edges.push({to:nodes.length-1, count:c, kind});
    });
  };
  add(center.teachers, 'teacher', 170, -Math.PI/2);
  add(center.students, 'student', 265, Math.PI/2);
  let scale = 1, ox = 0, oy = 0, drag = null, moved = false;
  const dark = () => document.documentElement.dataset.theme === 'dark' ||
    (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  function resize(){
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio || 1;
    canvas.width = w*dpr; canvas.height = h*dpr;
    scale = Math.min(w, h) / 620;
    ox = w/2; oy = h/2;
    render();
  }
  function render(){
    const dpr = devicePixelRatio || 1;
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,canvas.clientWidth,canvas.clientHeight);
    const X = n => ox + n.x*scale, Y = n => oy + n.y*scale;
    for (const e of edges){
      const n = nodes[e.to];
      ctx.beginPath(); ctx.moveTo(X(nodes[0]), Y(nodes[0])); ctx.lineTo(X(n), Y(n));
      ctx.strokeStyle = e.kind==='teacher' ? 'rgba(184,134,43,.55)' : 'rgba(74,127,165,.55)';
      ctx.lineWidth = Math.min(5, .7 + Math.sqrt(e.count)*.5); ctx.stroke();
    }
    ctx.textAlign = 'center';
    for (const n of nodes){
      ctx.beginPath(); ctx.arc(X(n), Y(n), n.r*scale+3, 0, Math.PI*2);
      ctx.fillStyle = n.kind==='center' ? '#0E6B4F' : n.kind==='teacher' ? '#B8862B' : '#4A7FA5';
      ctx.fill();
      ctx.fillStyle = dark() ? '#EDE8DC' : '#1C2A24';
      ctx.font = (n.kind==='center' ? '700 15px' : '13px') + ' Tajawal, sans-serif';
      const label = n.name.length > 26 ? n.name.slice(0,25)+'…' : n.name;
      ctx.fillText(label, X(n), Y(n) + n.r*scale + 16);
    }
  }
  canvas.addEventListener('pointerdown', e => { drag = {x:e.clientX, y:e.clientY}; moved = false; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX-drag.x, dy = e.clientY-drag.y;
    if (Math.abs(dx)+Math.abs(dy) > 4) moved = true;
    ox += dx; oy += dy; drag = {x:e.clientX, y:e.clientY}; render();
  });
  canvas.addEventListener('pointerup', e => {
    drag = null;
    if (moved) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX-rect.left, my = e.clientY-rect.top;
    for (const n of nodes.slice(1)){
      const dx = ox + n.x*scale - mx, dy = oy + n.y*scale - my;
      if (dx*dx+dy*dy <= Math.pow(n.r*scale+10,2)) { location.hash = '#/network/' + n.id; return; }
    }
  });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    scale = Math.max(.3, Math.min(3, scale * (e.deltaY < 0 ? 1.12 : .89)));
    render();
  }, {passive:false});
  addEventListener('resize', resize, {once:true});
  resize();
}

/* ---------- المصادر والمنهجية ---------- */
async function viewSources(){
  const m = await meta();
  app.innerHTML = `<h1>المصادر والمنهجية وحدود الدقة</h1>
  <section class="card"><h2>من أين جاءت البيانات؟</h2>
  <ul>
    <li><strong>نصوص الكتب الستة وبنية سجلاتها وأذكار رواتها ومعجمهم:</strong> مشروع
      <span dir="ltr">open-hadith-data</span> إصدار v0.13.0
      (<span dir="ltr">github.com/samt-qa/open-hadith-data</span>) — بيانات المشروع مرخّصة
      <strong>CC BY 4.0</strong> ونصوص الأحاديث تراث ملك عام. هذه الصفحة إسنادٌ لها.</li>
    <li><strong>تراجم الرواة ودرجاتهم وطبقاتهم:</strong> تقريب التهذيب لابن حجر (تراث ملك عام) عبر معجم المشروع:
      ${num(m.taqrib_unique)} راويًا برقم تقريب فريد، و${num(m.lexicon_ids)} معرف معجم.</li>
    <li><strong>المحتوى:</strong> ${num(m.hadiths)} حديثًا، ${num(m.mentions)} ذكر راوٍ،
      ${num(m.edges)} علاقة شيخ–تلميذ مستخرجة حسابيًا من تتابع الحلقات في الأسانيد المُسلَّمة.</li>
  </ul></section>
  <section class="card"><h2>حدّ الادعاء — اقرأه قبل أن تثق برقم</h2>
  <ul>
    <li>الأذكار وهوياتها هنا <strong>مُسلَّمة مقسّمة ومرتبة ومعيّنة من المصدر المرخّص كما هي</strong>؛
      لم نشغّل محرك حسم خاصًا بنا في هذا الإصدار. هذا
      <strong>تعيين هوية أذكار مصدر مرخّص، لا استخراج مستقل من النص الخام ولا حسم آلي من عندنا</strong>.</li>
    <li><strong>قياس تعيين المصدر نفسه:</strong> على عينة تأكيد خامسة مستقلة (300 حديث، 50/كتاب)
      بحقيقة يدوية بمراجعة شاملة مختومة، اتفق تعيين المصدر مع الهوية اليدوية في
      <strong>1,539/1,750 ذكرًا (87.94%)</strong>. الفروق موثقة حديثًا حديثًا في ملفات القياس؛
      هذا هو رقم دقة ما تراه هنا، بحدود العينة أدناه.</li>
    <li>محرك الحسم الخاص بنا قيست دقته على العينة نفسها (تعيين 99.01% مما حسمه، حسم 86.80%،
      فصل سند/متن حدّيًا 98.85% وتامًا 66.79%) لكنه <strong>لم يُشغَّل في هذا الإصدار</strong>،
      فلا تُنسب أرقامه لهذا المنتج. <strong>إنذار النسائي</strong> يخص ذلك المحرك:
      حسمه للنسائي منفردًا 80.50% (256/318) دون عتبة 85%؛ أما غير المحسوم في النسائي المشحون
      فهو 72 ذكرًا من 35,689 (0.20%) بتعيين المصدر.</li>
    <li>تحفظا تمثيل العينة: أبو داود 37 حديثًا متحققًا من 50، والعينة من مجمّع مصفّى
      لا تمثل الكتب الستة كاملة.</li>
    <li>استخراج الأذكار من النص الخام اختُبر في ثلاث جولات وأخفق دون العتبات
      (أفضل استدعاء 93.63% مقابل عتبة 98%)، فلم يُبنَ عليه شيء هنا.</li>
    <li>غير المحسوم في البيانات الكاملة: <strong>${num(m.unresolved)} ذكرًا</strong> من ${num(m.mentions)}،
      موسوم «غير محسوم» في السند ولا يُخمَّن أبدًا.</li>
  </ul></section>
  <section class="card"><h2>الأحكام على الأحاديث</h2>
  <p>المتاح بعد استبعاد غير المرخّص: <strong>${num(m.gradings_kept)} حكمًا للترمذي في جامعه فقط</strong>،
  كلام مؤلف متقدم منسوبًا لقائله لا بصوت التطبيق، و<strong>صفر لبقية الكتب الخمسة</strong>.
  المستبعد رخصةً ولم يدخل البناء: أحكام <span dir="ltr">external-db</span> (${num(m.gradings_excluded['gradings_excluded_external-db']||0)} في ملفات الكتب الستة)،
  وأحكام <span dir="ltr">albani-works</span> (${num(m.gradings_excluded['gradings_excluded_albani-works']||0)})،
  وأحكام الألباني الحديثة في طبعتي أبي داود وابن ماجه (${num(m.gradings_excluded.gradings_excluded_modern_albani||0)}) لعدم ثبوت أساس رخصة لها،
  والشروح ومجلد <span dir="ltr">external/</span> كليًا.</p></section>
  <section class="card"><h2>تنبيه</h2>
  <p>مدارات الحديث أداة بحث وتعليم مجانية، ليست مرجع إفتاء ولا بديلًا عن أهل الاختصاص،
  ولم تخضع لمراجعة مختص شرعي. إن وجدت خطأ في ربط راوٍ أو نص، فالمرجع طبعات الكتب المحققة والمكتبة الشاملة.</p>
  <p class="muted small">يعمل التطبيق دون اتصال بعد تحميل أجزائه أول مرة (كل كتاب يُحمَّل عند أول فتحه ويُخزَّن على جهازك).
  لا حسابات، لا إعلانات، لا تتبّع.</p></section>
  ${foot()}`;
}

/* ---------- التوجيه ---------- */
async function route(){
  const hash = location.hash || '#/';
  const [path, qs] = hash.slice(2).split('?');
  const params = new URLSearchParams(qs || '');
  const parts = path.split('/').filter(Boolean);
  document.querySelectorAll('[data-nav]').forEach(a => {
    const key = parts[0] || 'home';
    a.classList.toggle('active', a.dataset.nav === key ||
      (a.dataset.nav === 'books' && (key === 'book' || key === 'hadith')) ||
      (a.dataset.nav === 'narrators' && key === 'narrator'));
  });
  loading();
  try {
    if (!parts.length) await viewHome();
    else if (parts[0] === 'books') await viewBooks();
    else if (parts[0] === 'book') await viewBook(parts[1], params);
    else if (parts[0] === 'hadith') await viewHadith(parts[1], parts[2]);
    else if (parts[0] === 'search') await viewSearch(params);
    else if (parts[0] === 'narrators') await viewNarrators(params);
    else if (parts[0] === 'narrator') await viewNarrator(parts[1]);
    else if (parts[0] === 'network') await viewNetwork(parts[1]);
    else if (parts[0] === 'sources') await viewSources();
    else await viewHome();
  } catch (e) { fail(e); }
  app.focus({preventScroll:true});
  scrollTo(0, 0);
}
addEventListener('hashchange', route);
route();

/* الوضع الليلي + دون اتصال + PWA */
$('#theme-btn').addEventListener('click', () => {
  const cur = document.documentElement.dataset.theme ||
    (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('madarat-hadith-theme', next); } catch(e){}
});
const badge = $('#offline-badge');
const setBadge = () => { badge.hidden = navigator.onLine; };
addEventListener('online', setBadge); addEventListener('offline', setBadge); setBadge();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{});
