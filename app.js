/* Kalorie — offline calorie tracker
   Data: NutriDatabaze.cz v11.26 (ÚZEI, Praha) bundled locally + Open Food Facts for barcodes.
   Everything the user logs stays in localStorage on this device. */
(() => {
'use strict';

/* ------------------------------------------------------------------ utils */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r0 = n => Math.round(n || 0);
const r1 = n => Math.round((n || 0) * 10) / 10;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const plural = (n, one, few, many) => n === 1 ? one : n >= 2 && n <= 4 ? few : many;
const itemsTxt = n => `${n} ${plural(n, 'položka', 'položky', 'položek')}`;

/** Diacritics-insensitive fold — must match tools/convert.py */
const fold = s => s.toLowerCase().normalize('NFKD')
  .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').trim();

const iso = d => {                      // local date -> YYYY-MM-DD (never UTC-shifted)
  const p = new Date(d);
  p.setMinutes(p.getMinutes() - p.getTimezoneOffset());
  return p.toISOString().slice(0, 10);
};
let skewDays = 0;                       // test hook only (KT.skew), always 0 in real use
const today = () => { const d = new Date(); d.setDate(d.getDate() + skewDays); return iso(d); };
const shiftDay = (s, n) => { const d = new Date(s + 'T12:00'); d.setDate(d.getDate() + n); return iso(d); };
const DOW = ['neděle', 'pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota'];
const dayLabel = s => {
  if (s === today()) return 'Dnes';
  if (s === shiftDay(today(), -1)) return 'Včera';
  const d = new Date(s + 'T12:00');
  return `${DOW[d.getDay()]} ${d.getDate()}. ${d.getMonth() + 1}.`;
};

/* toast, optionally with one action button (used for "Zpět" / undo) */
let toastT;
const toast = (msg, act) => {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>` + (act ? `<button id="toastAct">${esc(act.label)}</button>` : '');
  t.hidden = false;
  if (act) $('#toastAct').onclick = () => { t.hidden = true; act.fn(); };
  clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), act ? 5000 : 2200);
};
const buzz = ms => { try { navigator.vibrate?.(ms); } catch {} };

/* tap + long-press on one element. After a long press the click that the
   browser may still send is swallowed, even if the element was re-rendered. */
let swallowClick = false;
document.addEventListener('click', e => {
  if (swallowClick) { swallowClick = false; e.stopPropagation(); e.preventDefault(); }
}, true);
document.addEventListener('pointerup', () => {
  if (swallowClick) setTimeout(() => { swallowClick = false; }, 60);
}, true);
function press(el, tap, long) {
  let t = null, sx = 0, sy = 0;
  const clear = () => { clearTimeout(t); t = null; };
  const fire = () => { clear(); swallowClick = true; buzz(25); long(); };
  el.addEventListener('pointerdown', e => { sx = e.clientX; sy = e.clientY; clear(); t = setTimeout(fire, 480); });
  el.addEventListener('pointermove', e => { if (t && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) clear(); });
  for (const n of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(n, clear);
  el.addEventListener('contextmenu', e => { e.preventDefault(); if (t) fire(); });
  el.addEventListener('click', tap);
}

/* ------------------------------------------------------------------ store */
const KEY = 'kalorie.v1';
const DEFAULTS = {
  goal: { kcal: 2000, prot: 120, carb: 230, fat: 65 },
  profile: { sex: 'm', age: 40, ht: 178, wt: 80, act: '1.375', adj: '0' },
  log: {}, custom: [], barcodes: {}, recent: [], fav: [],
  // v1.1
  units: {},        // "src:ref" -> [{ n: 'plátek', g: 15.6 }]
  quick: [],        // shortcuts: { k, src, ref, un, cnt } or { k, src, ref, un: null, g }
  meals: [],        // Moje jídla: { id, name, items: [{ src, ref, name, g, n, u?, cnt? }], cooked }
  energy: 'kcal',   // 'kcal' | 'kj' (display only; everything is stored in kcal)
  lastBackup: 0, nagSnooze: 0,
  seen: {}          // one-off hints already used (pick = multi-select)
};
let S = load();

/** Bring an older store (or backup) up to date. Never drops a field. */
function migrate(s) {
  if (!s.ver) {
    // v1 favourites become shortcuts without a fixed amount: a tap opens the amount sheet
    if (!s.quick.length && s.fav?.length) {
      s.quick = s.fav.map(k => { const [src, ...r] = k.split(':'); return { k: uid(), src, ref: r.join(':'), un: null, g: null }; });
    }
    s.ver = 2;
  }
  return s;
}
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return migrate(Object.assign(structuredClone(DEFAULTS), JSON.parse(raw)));
  } catch (e) { console.warn('store read failed', e); }
  return migrate(structuredClone(DEFAULTS));
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch (e) { toast('Úložiště je plné – zazálohujte a smažte staré dny'); }
}

/* energy unit (display only) */
const KJ = 4.184;
const EU = () => S.energy === 'kj' ? 'kJ' : 'kcal';
const en = kcal => r0(S.energy === 'kj' ? (kcal || 0) * KJ : kcal);
const enIn = v => S.energy === 'kj' ? v / KJ : v;

/* --------------------------------------------------------------- food data */
const MEALS = [
  { k: 'b', n: 'Snídaně' }, { k: 'l', n: 'Oběd' },
  { k: 'd', n: 'Večeře' }, { k: 's', n: 'Svačina' }
];
const mealNow = () => { const h = new Date().getHours(); return h < 10 ? 'b' : h < 15 ? 'l' : h < 21 ? 'd' : 's'; };
const mealName = k => MEALS.find(m => m.k === k)?.n || '';

let FOODS = [];
const dbReady = fetch('data/foods.json')
  .then(r => r.json())
  .then(j => { FOODS = j; })
  .catch(() => toast('Databázi potravin se nepodařilo načíst'));

const NUT = ['kcal', 'prot', 'carb', 'fat', 'sat', 'sug', 'fib', 'salt'];
/** Normalised nutrient block per 100 g. */
const nutriOf = f => { const o = {}; for (const k of NUT) o[k] = f[k] ?? null; return o; };
const scale = (n, g) => {
  const o = {}; for (const k in n) o[k] = n[k] == null ? null : n[k] * g / 100; return o;
};
const sumN = list => {
  const t = {}; for (const k of NUT) t[k] = 0;
  for (const { n, g } of list) { const s = scale(n, g); for (const k of NUT) t[k] += s[k] || 0; }
  return t;
};
const gr = x => Math.round(x * 10) / 10;           // grams to 0.1 g
const fkey = (src, ref) => src + ':' + ref;
const splitKey = k => { const [src, ...r] = k.split(':'); return { src, ref: r.join(':') }; };

const findFood = (src, ref) =>
  src === 'custom' ? S.custom.find(f => f.id === ref)
  : src === 'off'  ? S.barcodes[ref]?.food
  : src === 'meal' ? mealAsFood(mealById(ref))
  : FOODS.find(f => f.id === ref);

/* ----------------------------------------------------------- Moje jídla */
const mealById = id => S.meals.find(m => m.id === id);
/** live nutrients of an ingredient (falls back to the stored snapshot) */
const itemN = it => { const f = it.src !== 'meal' && findFood(it.src, it.ref); return f ? nutriOf(f) : it.n; };
const mealTotals = m => sumN(m.items.map(it => ({ n: itemN(it), g: it.g })));
/** A recipe (cooked weight known) behaves like a food per 100 g; a set is logged item by item. */
function mealAsFood(m) {
  if (!m) return null;
  const t = mealTotals(m);
  if (m.cooked) {
    const o = { id: m.id, cs: m.name, brand: `hotové ${r0(m.cooked)} g`, recipe: true };
    for (const k of NUT) o[k] = t[k] / m.cooked * 100;
    return o;
  }
  return { id: m.id, cs: m.name, brand: itemsTxt(m.items.length), set: true, ...t };
}

/* ---------------------------------------------------------------- pieces */
function unitsOf(src, ref) {
  const list = (S.units[fkey(src, ref)] || []).map(u => ({ ...u }));
  if (src === 'meal') { const m = mealById(ref); if (m?.cooked) list.push({ n: 'celé jídlo', g: m.cooked, auto: true }); }
  return list;
}
/** add or replace a piece; `old` = name of the piece being edited (rename keeps its place) */
function setUnit(src, ref, n, g, old = null) {
  const k = fkey(src, ref), a = S.units[k] || [];
  const at = a.findIndex(u => u.n === (old ?? n));
  const b = a.filter((u, i) => i === at || u.n !== n);
  const j = b.findIndex(u => u.n === (old ?? n));
  if (j >= 0) b[j] = { n, g }; else b.push({ n, g });
  S.units[k] = b;
  // a renamed piece keeps its shortcuts
  if (old && old !== n) for (const q of S.quick) if (q.src === src && q.ref === ref && q.un === old) q.un = n;
}
function delUnit(src, ref, n) {
  const k = fkey(src, ref);
  S.units[k] = (S.units[k] || []).filter(u => u.n !== n);
  if (!S.units[k].length) delete S.units[k];
}
/** Open Food Facts "serving_size" -> one piece. "1 plátek (15 g)" -> {n:'plátek', g:15}.
    No gram/ml figure -> null (v1.0 read "1 slice" as 1 g). OFF values for drinks are per
    100 ml, so ml is used like g. */
function parseServing(raw) {
  const s = String(raw || '').replace(/,/g, '.').trim();
  const m = s.match(/(\d+(?:\.\d+)?)\s*(g|ml)\b/i);
  if (!m) return null;
  const g = +m[1];
  if (!(g > 0 && g < 2000)) return null;
  let n = 'porce', cnt = 1;
  const lead = s.match(/^(\d+(?:\.\d+)?)\s*([^\d()=]+?)\s*[(=]/);
  if (lead && !/^(g|ml)\b/i.test(lead[2])) { cnt = +lead[1] || 1; n = lead[2]; }
  else { const l2 = s.match(/^([^\d()=]+?)\s*[(=]/); if (l2) n = l2[1]; }
  return { n: n.trim().toLowerCase().slice(0, 24) || 'porce', g: gr(g / cnt) };
}

/* ------------------------------------------------------------------ search */
function search(qRaw, { meals = true } = {}) {
  const q = fold(qRaw);
  if (!q) return [];
  const terms = q.split(' ').filter(Boolean);
  const pool = [
    ...(meals ? S.meals.map(m => ({ f: mealAsFood(m), src: 'meal', hay: fold(m.name) })) : []),
    ...S.custom.map(f => ({ f, src: 'custom', hay: fold(f.cs) })),
    ...FOODS.map(f => ({ f, src: 'db', hay: f.q }))
  ];
  // recent foods and shortcuts rank higher (KT does the same since 8.2.1)
  const boost = new Set([...S.recent.map(r => fkey(r.src, r.ref)), ...S.quick.map(x => fkey(x.src, x.ref))]);
  const out = [];
  for (const it of pool) {
    const hay = it.hay;
    if (!terms.every(t => hay.includes(t))) continue;
    // rank: whole-string prefix < word prefix < anywhere
    let score = 3;
    if (hay.startsWith(q)) score = 0;
    else if (new RegExp('(^| )' + terms[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(hay)) score = 1;
    if (it.src !== 'db') score -= 0.5;
    // enough to lift a recent word match above an unused prefix match, not more
    if (boost.has(fkey(it.src, it.f.id))) score -= 1.25;
    out.push({ ...it, score, len: hay.length });
  }
  out.sort((a, b) => a.score - b.score || a.len - b.len);
  return out.slice(0, 80);
}

/** foods eaten at this meal at least twice in the last 30 days, most frequent first */
function frequent(meal, n = 6) {
  const cnt = new Map();
  for (let i = 0; i < 30; i++) {
    for (const e of entriesOf(shiftDay(today(), -i))) {
      if (e.meal !== meal) continue;
      const k = fkey(e.src, e.ref); cnt.set(k, (cnt.get(k) || 0) + 1);
    }
  }
  return [...cnt].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => splitKey(k));
}

/* --------------------------------------------------------------- day totals */
function entriesOf(d) { return S.log[d] || []; }
function totals(d) {
  const t = { kcal: 0, prot: 0, carb: 0, fat: 0, sat: 0, sug: 0, fib: 0, salt: 0 };
  for (const e of entriesOf(d)) {
    const s = scale(e.n, e.g);
    for (const k in t) t[k] += s[k] || 0;
  }
  return t;
}
const amtTxt = e => e.u ? `${r1(e.cnt)}× ${e.u.n}` : `${r1(e.g)} g`;
const entryLabel = e => e.u ? `${r1(e.cnt)}× ${e.u.n} · ${r0(e.g)} g` : `${r1(e.g)} g`;

function pushRecent(src, ref) {
  S.recent = [{ src, ref }, ...S.recent.filter(r => !(r.src === src && r.ref === ref))].slice(0, 20);
}
/** Write one entry into `d`. With merge, a same food + same piece in the same meal
    is counted up instead (tap a shortcut twice = 2×). Returns { e, undo }. */
function logEntry({ food, src, ref, g, meal, u = null, cnt = null, d = day }, merge = false, recent = true) {
  const list = (S.log[d] ||= []);
  if (merge) {
    const ex = list.find(e => e.src === src && e.ref === ref && e.meal === meal && (e.u?.n ?? null) === (u?.n ?? null));
    if (ex) {
      const prev = { g: ex.g, cnt: ex.cnt };
      if (u) { ex.cnt = r1((ex.cnt || 0) + cnt); ex.g = gr(ex.cnt * u.g); ex.u = { n: u.n, g: u.g }; }
      else ex.g = gr(ex.g + g);
      if (recent) pushRecent(src, ref);
      return { e: ex, undo: () => { ex.g = prev.g; ex.cnt = prev.cnt; } };
    }
  }
  const e = { k: uid(), name: food.cs, src, ref, g: gr(g), meal, n: nutriOf(food), ts: Date.now() };
  if (u) { e.u = { n: u.n, g: u.g }; e.cnt = cnt; }
  list.push(e);
  if (recent) pushRecent(src, ref);
  return { e, undo: () => { S.log[d] = (S.log[d] || []).filter(x => x !== e); if (!S.log[d].length) delete S.log[d]; } };
}
function removeEntries(d, list) {
  const ks = new Set(list.map(e => e.k));
  const before = S.log[d] || [];
  const removed = before.filter(e => ks.has(e.k));
  S.log[d] = before.filter(e => !ks.has(e.k));
  if (!S.log[d].length) delete S.log[d];
  return () => { S.log[d] = [...(S.log[d] || []), ...removed].sort((a, b) => a.ts - b.ts); };
}
/** copy entries into day `d` (meal = null keeps each entry's meal); keep = same keys (move) */
function copyEntries(list, d, meal, keep = false) {
  const now = Date.now();
  const made = list.map((e, i) => ({ ...structuredClone(e), k: keep ? e.k : uid(), meal: meal || e.meal, ts: keep ? e.ts : now + i }));
  (S.log[d] ||= []).push(...made);
  const ks = new Set(made.map(e => e.k));
  return () => { S.log[d] = (S.log[d] || []).filter(e => !ks.has(e.k)); if (!S.log[d].length) delete S.log[d]; };
}

/* ====================================================================== UI */
let day = today(), shownToday = day;
let tab = 'today';
let addMeal = mealNow();       // which meal the Add view writes into
let sel = null;                // Set of selected entry keys (Today multi-select)

function go(t) {
  tab = t;
  if (t !== 'today' && sel) sel = null;
  $$('.view').forEach(v => (v.hidden = v.id !== 'view-' + t));
  $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  if (t === 'today') renderToday();
  if (t === 'history') renderHistory();
  if (t === 'settings') renderSettings();
  if (t === 'add') {
    renderAddHead(); renderChips(); renderResults(qIn.value.trim());
    // with shortcuts on screen the keyboard would only cover them
    if (!S.quick.length) setTimeout(() => $('#q').focus(), 60);
  }
}
function rerender() {
  if (tab === 'today') renderToday();
  else if (tab === 'add') { renderAddHead(); renderChips(); renderResults(qIn.value.trim()); }
  else if (tab === 'settings') renderSettings();
  else if (tab === 'history') renderHistory();
}
const undoToast = (msg, undo) => toast(msg, { label: 'Zpět', fn: () => { undo(); save(); rerender(); } });

$$('.tabs button').forEach(b => b.onclick = () => {
  if (b.dataset.tab === 'add') addMeal = mealNow();
  go(b.dataset.tab);
});

/* ---------------------------------------------------------------- TODAY */
/** most recent day (within a week before `day`) on which this meal was logged */
function lastMealDay(meal) {
  for (let i = 1; i <= 7; i++) {
    const d = shiftDay(day, -i);
    const es = entriesOf(d).filter(e => e.meal === meal);
    if (es.length) return { d, label: dayLabel(d).toLowerCase(), n: es.length, kcal: es.reduce((a, e) => a + e.n.kcal * e.g / 100, 0) };
  }
  return null;
}

function renderToday() {
  $('#dayLabel').textContent = dayLabel(day);
  $('#dayNext').style.visibility = day >= today() ? 'hidden' : 'visible';
  renderNag();

  const t = totals(day), g = S.goal;
  const pct = g.kcal ? t.kcal / g.kcal : 0;
  const C = 2 * Math.PI * 52;
  const fg = $('#ringFg');
  fg.style.strokeDashoffset = C * (1 - Math.min(pct, 1));
  fg.classList.toggle('over', pct > 1.02);
  $('#kcalNow').textContent = en(t.kcal);
  $('#kcalGoal').textContent = `/ ${en(g.kcal)} ${EU()}`;

  $('#macroBars').innerHTML = [
    ['Bílkoviny', t.prot, g.prot, 'prot'],
    ['Sacharidy', t.carb, g.carb, 'carb'],
    ['Tuky', t.fat, g.fat, 'fat']
  ].map(([n, v, goal, c]) => `
    <div class="mac">
      <div class="lbl"><span>${n}</span><b>${r0(v)}${goal ? ' / ' + r0(goal) : ''} g</b></div>
      <div class="bar"><i style="width:${Math.min(100, goal ? v / goal * 100 : 0)}%;background:var(--${c})"></i></div>
    </div>`).join('');

  const list = entriesOf(day);
  $('#meals').innerHTML = MEALS.map(m => {
    const es = list.filter(e => e.meal === m.k);
    const kc = es.reduce((a, e) => a + (e.n.kcal * e.g / 100), 0);
    const again = !es.length && !sel ? lastMealDay(m.k) : null;
    return `<div class="meal">
      <div class="meal-h">${m.n}${es.length ? `<b>${en(kc)} ${EU()}</b><button class="mh-more" data-pick="${m.k}" aria-label="Vybrat položky">⋯</button>` : ''}</div>
      <div class="meal-body">
        ${es.map(e => `
          <button class="entry${sel?.has(e.k) ? ' picked' : ''}" data-edit="${e.k}">
            ${sel ? '<span class="ck"></span>' : ''}
            <span class="nm"><b>${esc(e.name)}</b><small>${esc(entryLabel(e))}</small></span>
            <span class="kc">${en(e.n.kcal * e.g / 100)}</span>
          </button>`).join('')
        || '<div class="empty">Zatím nic</div>'}
        ${again ? `<button class="again" data-again="${m.k}" data-from="${again.d}">↺ Jako ${esc(again.label)} · ${itemsTxt(again.n)} · ${en(again.kcal)} ${EU()}</button>` : ''}
        ${sel ? '' : `<button class="add-inline" data-meal="${m.k}">+ Přidat</button>`}
      </div></div>`;
  }).join('');

  $('#pickTip').hidden = !list.length || !!sel || !!S.seen.pick;
  $$('#meals [data-edit]').forEach(b => press(b, () => {
    const k = b.dataset.edit;
    if (sel) { sel.has(k) ? sel.delete(k) : sel.add(k); if (!sel.size) sel = null; renderToday(); }
    else openEntry(k);
  }, () => {
    if (!S.seen.pick) { S.seen.pick = 1; save(); }
    (sel ||= new Set()).add(b.dataset.edit); renderToday();
  }));
  $$('#meals [data-pick]').forEach(b => b.onclick = () => {
    sel ||= new Set();
    entriesOf(day).filter(e => e.meal === b.dataset.pick).forEach(e => sel.add(e.k));
    renderToday();
  });
  $$('#meals [data-again]').forEach(b => b.onclick = () => copyMealFrom(b.dataset.from, b.dataset.again));
  $$('#meals [data-meal]').forEach(b => b.onclick = () => { addMeal = b.dataset.meal; go('add'); });
  renderSelBar();
}

function copyMealFrom(d, meal) {
  const src = entriesOf(d).filter(e => e.meal === meal);
  const undo = copyEntries(src, day, null);
  save(); renderToday(); buzz(12);
  undoToast(`Zkopírováno: ${itemsTxt(src.length)}`, undo);
}

$('#dayPrev').onclick = () => { sel = null; day = shiftDay(day, -1); renderToday(); };
$('#dayNext').onclick = () => { if (day < today()) { sel = null; day = shiftDay(day, 1); renderToday(); } };
$('#dayLabel').onclick = () => { sel = null; day = today(); renderToday(); };
$('#fabAdd').onclick = () => { addMeal = mealNow(); go('add'); };

/* a day that was open overnight must not keep logging into yesterday */
function checkDay() {
  const t = today();
  if (t === shownToday) return;
  if (day === shownToday) day = t;
  shownToday = t; sel = null;
  if (tab === 'today') renderToday();
  if (tab === 'add') renderAddHead();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDay(); });
addEventListener('focus', checkDay);
setInterval(checkDay, 60000);

/* ------------------------------------------------------- multi-select */
function renderSelBar() {
  const bar = $('#selBar');
  bar.hidden = !sel;
  $('#fabAdd').hidden = !!sel;
  $('#view-today').classList.toggle('selecting', !!sel);
  if (sel) $('#selN').textContent = `${sel.size} ${plural(sel.size, 'vybraná', 'vybrané', 'vybraných')}`;
}
const entryToItem = e => ({ src: e.src, ref: e.ref, name: e.name, g: e.g, n: { ...e.n }, ...(e.u ? { u: { ...e.u }, cnt: e.cnt } : {}) });

$('#selBar').onclick = ev => {
  const a = ev.target.closest('[data-act]')?.dataset.act;
  if (!a) return;
  if (a === 'x') { sel = null; return renderToday(); }
  if (a === 'all') { sel = new Set(entriesOf(day).map(x => x.k)); return renderToday(); }
  const picked = entriesOf(day).filter(x => sel?.has(x.k));
  if (!picked.length) return;
  if (a === 'copy' || a === 'move') return targetSheet(a, picked);
  if (a === 'save') return mealSheet(null, picked.map(entryToItem), () => { sel = null; });
  if (a === 'del') {
    const undo = removeEntries(day, picked);
    sel = null; save(); renderToday();
    undoToast(`Smazáno: ${itemsTxt(picked.length)}`, undo);
  }
};

function targetSheet(mode, picked) {
  const T = today(), Y = shiftDay(T, -1);
  let td = day !== T ? T : Y, tm = '', other = false;
  const verb = mode === 'copy' ? 'Kopírovat' : 'Přesunout';
  openSheet(`
    <h2>${verb} ${itemsTxt(picked.length)}</h2>
    <p class="sub">Vyberte den a jídlo.</p>
    <div class="segs" style="grid-template-columns:repeat(3,1fr)">
      <button data-td="${T}">Dnes</button><button data-td="${Y}">Včera</button><button data-td="other">Jiný den</button>
    </div>
    <div class="amt" id="tdOther" hidden><input autocomplete="off" id="tdDate" type="date" max="${T}" value="${td}" style="font-size:18px"></div>
    <div class="segs" style="grid-template-columns:repeat(5,1fr)">
      <button data-tm="">Stejné</button>${MEALS.map(m => `<button data-tm="${m.k}">${m.n}</button>`).join('')}
    </div>
    <button class="btn" id="tGo">${verb}</button>`);
  const paint = () => {
    $$('.sheet [data-td]').forEach(b => b.classList.toggle('on', other ? b.dataset.td === 'other' : b.dataset.td === td));
    $('#tdOther').hidden = !other;
    $$('.sheet [data-tm]').forEach(b => b.classList.toggle('on', b.dataset.tm === tm));
  };
  $$('.sheet [data-td]').forEach(b => b.onclick = () => {
    other = b.dataset.td === 'other';
    if (!other) td = b.dataset.td; else td = $('#tdDate').value || td;
    paint();
  });
  $('#tdDate').onchange = e => { if (e.target.value) td = e.target.value; };
  $$('.sheet [data-tm]').forEach(b => b.onclick = () => { tm = b.dataset.tm; paint(); });
  paint();
  $('#tGo').onclick = () => {
    if (!td || td > T) return toast('Vyberte den');
    if (mode === 'move' && td === day && !tm) return toast('Vyberte jiný den nebo jídlo');
    let undo;
    if (mode === 'copy') undo = copyEntries(picked, td, tm || null);
    else { const u1 = removeEntries(day, picked); const u2 = copyEntries(picked, td, tm || null, true); undo = () => { u2(); u1(); }; }
    sel = null; save(); closeSheet(); renderToday(); buzz(12);
    undoToast(`${mode === 'copy' ? 'Zkopírováno' : 'Přesunuto'}: ${itemsTxt(picked.length)} → ${dayLabel(td)}${tm ? ', ' + mealName(tm) : ''}`, undo);
  };
}

/* ------------------------------------------------------------ backups */
function renderNag() {
  const box = $('#nag');
  const days = Object.keys(S.log).length;
  const age = S.lastBackup ? Math.floor((Date.now() - S.lastBackup) / 864e5) : null;
  const show = days >= 3 && (age === null || age >= 7) && !(S.nagSnooze > Date.now());
  box.hidden = !show;
  if (!show) return;
  box.innerHTML = `<span>${age === null ? 'Deník zatím nemá zálohu.' : `Poslední záloha před ${age} dny.`}</span>
    <button id="nagGo">Zálohovat</button><button id="nagX" aria-label="Připomenout později">×</button>`;
  $('#nagGo').onclick = backup;
  $('#nagX').onclick = () => { S.nagSnooze = Date.now() + 3 * 864e5; save(); renderNag(); };
}
/** Share the backup file (Drive, mail, …) where the phone supports it, else download it. */
async function backup() {
  const name = `kalorie-zaloha-${today()}.json`;
  const json = JSON.stringify({ ...S, lastBackup: Date.now() }, null, 1);
  const file = new File([json], name, { type: 'application/json' });
  const done = how => { S.lastBackup = Date.now(); S.nagSnooze = 0; save(); rerender(); toast(how); };
  // Chrome shares only a fixed list of file types and .json is not on it; .txt is.
  // Import reads either.
  const txt = new File([json], name.replace(/json$/, 'txt'), { type: 'text/plain' });
  const shareable = [file, txt].find(f => navigator.canShare?.({ files: [f] }));
  if (shareable) {
    try { await navigator.share({ files: [shareable], title: 'Kalorie – záloha' }); return done('Záloha odeslána'); }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  done('Záloha stažena');
}

/* ----------------------------------------------------------------- ADD VIEW */
function renderAddHead() {
  $('#addTitle').textContent = day === today() ? 'Přidat jídlo' : `Přidat · ${dayLabel(day)}`;
  $('#mealPick').innerHTML = MEALS.map(m => `<button data-am="${m.k}" class="${m.k === addMeal ? 'on' : ''}">${m.n}</button>`).join('');
  $$('#mealPick button').forEach(b => b.onclick = () => {
    addMeal = b.dataset.am; renderAddHead();
    if (!qIn.value.trim()) renderResults('');
  });
}

const resultRow = (f, src) => {
  const tag = src === 'custom' ? '<span class="tag">vlastní</span>'
    : src === 'off' ? '<span class="tag">produkt</span>'
    : src === 'meal' ? `<span class="tag">${f.set ? 'jídlo' : 'recept'}</span>` : '';
  const sub = src === 'db' ? (f.en || '') : (f.brand || '');
  return `<button class="res" data-src="${src}" data-ref="${esc(f.id)}">
      <span class="nm"><b>${esc(f.cs)}${tag}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>
      <span class="kc">${en(f.kcal)} ${EU()}<br>${f.set ? 'celkem' : '/100 g'}</span>
    </button>`;
};

/* NutriDatabaze.cz terms, Art. 6: credit wherever the data is shown to the public */
const CREDIT = '<p class="hint credit">Na základě dat z <a href="http://www.nutridatabaze.cz/" target="_blank" rel="noopener">NutriDatabaze.cz</a>, verze 11.26, ÚZEI, Praha</p>';

function renderResults(q) {
  const box = $('#results');
  if (!q) { box.innerHTML = renderHome(); wireResults(); return; }
  const hits = search(q);
  // offered under the hits too: the database often has "mango" but not the bag in your hand
  const mk = `<button class="btn ghost" id="mkCustom">+ Vytvořit „${esc(q)}“ jako vlastní potravinu</button>`;
  box.innerHTML = hits.length
    ? hits.map(h => resultRow(h.f, h.src)).join('') + mk + (hits.some(h => h.src === 'db') ? CREDIT : '') + '<div class="spacer"></div>'
    : `<div class="empty">Nic nenalezeno.<br><br></div>${mk}`;
  wireResults(q);
}

const TIP = '<p class="hint tip">Tip: v okně potraviny klepněte na „Vytvořit zkratku“. Zkratka se objeví nahoře a zapíše se jedním klepnutím (podržením ji upravíte).</p>';
function renderHome() {
  const used = new Set();
  const rows = list => list.map(({ src, ref }) => {
    const k = fkey(src, ref);
    if (used.has(k)) return '';
    const f = findFood(src, ref);
    if (!f) return '';
    used.add(k);
    return resultRow(f, src);
  }).filter(Boolean);
  const sec = (title, items) => `<div class="meal-h" style="padding-left:2px">${esc(title)}</div>${items.join('')}`;
  const secs = [];
  const mine = rows(S.meals.map(m => ({ src: 'meal', ref: m.id })));
  if (mine.length) secs.push(sec('Moje jídla', mine));
  const fr = rows(frequent(addMeal));
  if (fr.length) secs.push(sec(`Často – ${mealName(addMeal).toLowerCase()}`, fr));
  const rc = rows(S.recent);
  if (rc.length) secs.push(sec('Naposledy použité', rc));
  if (!secs.length) return '<div class="empty">Začněte psát název potraviny<br>nebo naskenujte čárový kód.</div>' + TIP + CREDIT;
  return secs.join('') + (S.quick.length ? '' : TIP) + CREDIT + '<div class="spacer"></div>';
}

function wireResults(q) {
  $$('#results .res').forEach(b => b.onclick = () => {
    const f = findFood(b.dataset.src, b.dataset.ref);
    if (!f) return;
    if (f.set) openSet(b.dataset.ref); else openAdd(f, b.dataset.src, b.dataset.ref);
  });
  const mk = $('#mkCustom');
  if (mk) mk.onclick = () => customSheet(null, q);
}

const qIn = $('#q');
let searchT;
qIn.oninput = () => {
  $('#qClear').hidden = !qIn.value;
  clearTimeout(searchT);
  searchT = setTimeout(() => renderResults(qIn.value.trim()), 110);
};
$('#qClear').onclick = () => { qIn.value = ''; $('#qClear').hidden = true; renderResults(''); qIn.focus(); };

/* ------------------------------------------------------------- shortcuts */
function quickInfo(q) {
  if (q.src === 'meal' && !mealById(q.ref)?.cooked) { const m = mealById(q.ref); return m ? { name: m.name, amt: 'celé jídlo' } : null; }
  const f = findFood(q.src, q.ref);
  if (!f) return null;
  if (q.un) return { name: f.cs, amt: `${r1(q.cnt)}× ${q.un}` };
  return { name: f.cs, amt: q.g ? `${r1(q.g)} g` : '★ množství' };
}
function renderChips() {
  $('#chips').innerHTML = S.quick.map(q => {
    const i = quickInfo(q);
    return i ? `<button class="chip" data-q="${q.k}"><b>${esc(i.name)}</b><small>${esc(i.amt)}</small></button>` : '';
  }).join('');
  $$('#chips .chip').forEach(b => {
    const q = S.quick.find(x => x.k === b.dataset.q);
    press(b, () => fireQuick(q), () => editQuick(q));
  });
}
function fireQuick(q) {
  if (q.src === 'meal' && !mealById(q.ref)?.cooked) return logSet(q.ref, addMeal);
  const f = findFood(q.src, q.ref);
  if (!f) return toast('Potravina už neexistuje');
  let u = null, cnt = null, g = q.g;
  if (q.un) {
    u = unitsOf(q.src, q.ref).find(x => x.n === q.un);
    if (!u) return openAdd(f, q.src, q.ref);
    cnt = q.cnt; g = cnt * u.g;
  }
  if (!g) return openAdd(f, q.src, q.ref);          // v1 favourite: amount chosen each time
  const r = logEntry({ food: f, src: q.src, ref: q.ref, g, meal: addMeal, u: u && { n: u.n, g: u.g }, cnt }, true);
  save(); buzz(12); renderResults(qIn.value.trim());
  undoToast(`${f.cs} · ${amtTxt(r.e)} → ${mealName(addMeal).toLowerCase()}`, r.undo);
}
function editQuick(q) {
  if (q.src === 'meal' && !mealById(q.ref)?.cooked) return openSet(q.ref);
  const f = findFood(q.src, q.ref);
  if (!f) { S.quick = S.quick.filter(x => x !== q); save(); return renderChips(); }
  openAdd(f, q.src, q.ref, null, q.un ? { un: q.un, cnt: q.cnt } : { un: null, g: q.g || undefined });
}

/* -------------------------------------------------------------- ADD SHEET */
const sheetWrap = $('#sheetWrap'), sheetEl = $('#sheet');
function closeSheet() { sheetWrap.hidden = true; sheetEl.innerHTML = ''; }
sheetWrap.onclick = e => { if (e.target.dataset.close !== undefined) closeSheet(); };
function openSheet(html) {
  $('#toast').hidden = true;            // an undo toast would sit on the sheet's buttons
  sheetEl.innerHTML = '<div class="grab"></div>' + html; sheetWrap.hidden = false; sheetEl.scrollTop = 0;
}

const nutriBoxes = s => {
  const v = x => x == null ? '—' : r1(x);
  return `
      <div><b>${en(s.kcal)}</b><small>${EU()}</small></div>
      <div class="p"><b>${v(s.prot)}</b><small>bílkoviny</small></div>
      <div class="c"><b>${v(s.carb)}</b><small>sacharidy</small></div>
      <div class="f"><b>${v(s.fat)}</b><small>tuky</small></div>`;
};
const UNIT_NAMES = ['plátek', 'kus', 'porce', 'krajíc', 'lžíce', 'lžička', 'hrnek', 'sklenice', 'balení'];

/** Add/edit amount sheet. `existing` = entry key when editing.
    opts: { un, cnt } or { un: null, g } to preselect a piece/amount (from a shortcut). */
function openAdd(food, src, ref, existing, opts = {}) {
  const n = nutriOf(food);
  const ent = existing ? entriesOf(day).find(e => e.k === existing) : null;
  let units = [];
  const loadUnits = () => {
    units = unitsOf(src, ref);
    if (ent?.u && !units.some(u => u.n === ent.u.n)) units.push({ ...ent.u, gone: true });
  };
  loadUnits();
  const firstUser = units.find(u => !u.auto && !u.gone);
  let un = ent ? (ent.u?.n ?? null) : opts.un !== undefined ? opts.un : (firstUser?.n ?? null);
  let val = ent ? (ent.u ? ent.cnt : ent.g) : un ? (opts.cnt || 1) : (opts.g || food.serving || 100);
  let meal = ent ? ent.meal : addMeal;
  const U = () => un ? units.find(u => u.n === un) : null;
  const grams = () => un ? gr(val * (U()?.g || 0)) : val;

  openSheet(`
    <h2>${esc(food.cs)}</h2>
    <p class="sub">${esc(food.brand || food.en || '')}${food.sci ? ' · <i>' + esc(food.sci) + '</i>' : ''}</p>
    <div class="units" id="unitRow"></div>
    <div id="uForm" hidden></div>
    <div class="amt">
      <button class="step" data-step="-1">−</button>
      <input autocomplete="off" id="amt" type="number" inputmode="decimal" min="0" step="any">
      <span class="unit" id="amtU">g</span>
      <button class="step" data-step="1">+</button>
    </div>
    <p class="eq" id="eq"></p>
    <div class="quick" id="presets"></div>

    <div class="segs">${MEALS.map(m => `<button data-meal="${m.k}" class="${m.k === meal ? 'on' : ''}">${m.n}</button>`).join('')}</div>

    <div class="nutri" id="nutri"></div>
    <div class="detail" id="detail"></div>

    <button class="btn" id="okBtn">${ent ? 'Uložit změnu' : 'Přidat do deníku'}</button>
    <button class="btn ghost" id="quickBtn"></button>
    ${ent ? '<button class="btn danger" id="delBtn">Odebrat ze dne</button>' : ''}
  `);

  const amt = $('#amt');
  const qMatch = () => S.quick.find(x => x.src === src && x.ref === ref && (x.un ?? null) === (un ?? null));
  const amtNow = () => un ? `${r1(val)}× ${un}` : `${r1(val)} g`;

  const paint = () => {
    const g = grams();
    // pieces row
    const cur = U();
    $('#unitRow').innerHTML =
      `<button data-un="" class="${!un ? 'on' : ''}">g</button>` +
      units.map(u => `<button data-un="${esc(u.n)}" class="${u.n === un ? 'on' : ''}">${esc(u.n)} <small>${r1(u.g)} g</small></button>`).join('') +
      '<button id="uAdd">+ kus</button>' +
      (cur && !cur.auto && !cur.gone ? '<button id="uEdit" aria-label="Upravit kus">✎</button>' : '');
    $$('#unitRow [data-un]').forEach(b => b.onclick = () => {
      const next = b.dataset.un || null;
      if (next === un) return;
      if (next) { un = next; val = 1; } else { val = grams(); un = null; }
      amt.value = r1(val); paint();
    });
    $('#uAdd').onclick = () => unitForm(null);
    $('#uEdit')?.addEventListener('click', () => unitForm(U()));

    $('#amtU').textContent = un || 'g';
    $('#eq').textContent = un ? `= ${r1(g)} g` : '';
    const presets = un ? [0.5, 1, 2, 3]
      : [...new Set([food.serving, 50, 100, 150, 200].filter(Boolean))].sort((a, b) => a - b).slice(0, 4);
    // four presets keep the row from wrapping on a narrow phone
    $('#presets').innerHTML = presets.map(p => `<button data-set="${p}" class="${+p === +val ? 'on' : ''}">${un ? (p === 0.5 ? '½' : p) + '×' : p + ' g'}</button>`).join('');
    $$('#presets button').forEach(b => b.onclick = () => { setV(+b.dataset.set); buzz(8); });

    const s = scale(n, g);
    const v = x => x == null ? '—' : r1(x);
    $('#nutri').innerHTML = nutriBoxes(s);
    $('#detail').innerHTML = [
      ['z toho cukry', s.sug, 'g'], ['z toho nasycené MK', s.sat, 'g'],
      ['vláknina', s.fib, 'g'], ['sůl', s.salt, 'g']
    ].map(([l, val2, u]) => `<div class="row"><span>${l}</span><b>${v(val2)} ${u}</b></div>`).join('');

    const ex = qMatch();
    const same = ex && (un ? ex.cnt === val : ex.g === val);
    $('#quickBtn').textContent = same ? '✕ Odebrat zkratku'
      : ex ? `⚡ Změnit zkratku na ${amtNow()}` : `⚡ Vytvořit zkratku: ${amtNow()}`;
  };
  const setV = x => { val = Math.max(0, r1(x)); amt.value = val; paint(); };

  function unitForm(edit) {
    const box = $('#uForm');
    box.hidden = false;
    box.innerHTML = `
      <div class="card uform">
        <label class="row" style="border-bottom:0"><span>Název</span><input id="uNm" type="text" autocomplete="off" value="${esc(edit?.n || '')}" placeholder="plátek" style="width:56%;text-align:left"></label>
        <div class="unames" id="uNames">${UNIT_NAMES.map(x => `<button type="button" data-un="${x}">${x}</button>`).join('')}</div>
        <label class="row"><span>Počet kusů</span><input autocomplete="off" id="uCnt" type="number" inputmode="decimal" value="1"></label>
        <label class="row"><span>Váží celkem</span><input autocomplete="off" id="uG" type="number" inputmode="decimal" value="${edit ? r1(edit.g) : ''}"><em>g</em></label>
        <p class="hint" id="uHint">Zvažte víc kusů najednou, průměr bude přesnější.</p>
        <div class="ubtns"><button class="btn" id="uSave">Uložit kus</button>
          ${edit ? '<button class="btn danger" id="uDel">Smazat</button>' : ''}
          <button class="btn ghost" id="uCancel">Zrušit</button></div>
      </div>`;
    const hint = () => {
      const c = parseFloat($('#uCnt').value.replace(',', '.')), w = parseFloat($('#uG').value.replace(',', '.'));
      if (c > 0 && w > 0) $('#uHint').textContent = `1 ${$('#uNm').value.trim() || 'kus'} = ${r1(w / c)} g`;
    };
    const paintNames = () => $$('#uNames button').forEach(b => b.classList.toggle('on', b.dataset.un === $('#uNm').value.trim()));
    ['uNm', 'uCnt', 'uG'].forEach(id => $('#' + id).oninput = hint);
    $('#uNm').addEventListener('input', paintNames);
    $$('#uNames button').forEach(b => b.onclick = () => {
      $('#uNm').value = b.dataset.un; paintNames(); hint();
      $('#uCnt').focus(); $('#uCnt').select();            // next: how many pieces
    });
    paintNames();
    $(edit ? '#uG' : '#uNm').focus();
    $('#uCancel').onclick = () => { box.hidden = true; box.innerHTML = ''; };
    $('#uSave').onclick = () => {
      const name = $('#uNm').value.trim() || 'kus';
      const c = parseFloat($('#uCnt').value.replace(',', '.')), w = parseFloat($('#uG').value.replace(',', '.'));
      if (!(c > 0 && w > 0)) return toast('Zadejte počet a váhu');
      setUnit(src, ref, name, gr(w / c), edit?.n ?? null);
      save(); loadUnits();
      if (!edit || un === edit.n) { un = name; if (!edit) val = 1; }
      amt.value = r1(val);
      box.hidden = true; box.innerHTML = '';
      paint(); toast(`Uloženo: 1 ${name} = ${r1(w / c)} g`);
    };
    $('#uDel')?.addEventListener('click', () => {
      const g0 = grams();
      delUnit(src, ref, edit.n); save(); loadUnits();
      if (un === edit.n) { un = null; val = g0; amt.value = r1(val); }
      box.hidden = true; box.innerHTML = '';
      paint(); toast('Kus smazán');
    });
  }

  amt.value = r1(val);
  amt.oninput = () => { val = Math.max(0, +amt.value || 0); paint(); };
  amt.onfocus = () => amt.select();
  $$('.sheet .step').forEach(b => b.onclick = () => {
    const d = +b.dataset.step;
    if (un) setV(d < 0 ? (val > 1 ? val - 1 : 0.5) : (val < 1 ? 1 : val + 1));
    else setV(val + d * 10);
  });
  $$('.segs button').forEach(b => b.onclick = () => {
    meal = b.dataset.meal;
    $$('.segs button').forEach(x => x.classList.toggle('on', x === b));
  });
  paint();

  $('#okBtn').onclick = () => {
    const g = grams();
    if (!g) { toast('Zadejte množství'); return; }
    const u = U(), uu = u ? { n: u.n, g: u.g } : null;
    if (ent) {
      ent.g = g; ent.meal = meal;
      if (uu) { ent.u = uu; ent.cnt = val; } else { delete ent.u; delete ent.cnt; }
    } else logEntry({ food, src, ref, g, meal, u: uu, cnt: uu ? val : null });
    save(); closeSheet(); buzz(12);
    toast(ent ? 'Upraveno' : `Přidáno – ${en(n.kcal * g / 100)} ${EU()}`);
    go('today');
  };

  $('#delBtn')?.addEventListener('click', () => {
    const undo = removeEntries(day, [ent]);
    save(); closeSheet(); renderToday();
    undoToast('Odebráno', undo);
  });

  $('#quickBtn').onclick = () => {
    const ex = qMatch();
    const same = ex && (un ? ex.cnt === val : ex.g === val);
    if (same) { S.quick = S.quick.filter(x => x !== ex); toast('Zkratka odebrána'); }
    else {
      if (!grams()) return toast('Zadejte množství');
      const amtFields = un ? { un, cnt: val } : { un: null, g: val };
      if (ex) { delete ex.cnt; delete ex.g; Object.assign(ex, amtFields); toast('Zkratka změněna'); }
      else { S.quick = [{ k: uid(), src, ref, ...amtFields }, ...S.quick].slice(0, 30); toast('Zkratka vytvořena'); }
    }
    save(); renderChips(); paint();
  };
}

function openEntry(key) {
  const e = entriesOf(day).find(x => x.k === key);
  if (!e) return;
  // rebuild a food-like object from the stored snapshot (survives DB changes)
  const f = { id: e.ref, cs: e.name, ...e.n };
  const live = findFood(e.src, e.ref);
  if (live) { f.en = live.en; f.sci = live.sci; f.brand = live.brand; f.serving = live.serving; }
  openAdd(f, e.src, e.ref, key);
}

/* ------------------------------------------------------- Moje jídla UI */
const itLabel = it => it.u ? `${r1(it.cnt)}× ${it.u.n} · ${r0(it.g)} g` : `${r1(it.g)} g`;

/** log every item of a set into `meal` of the open day, one undo for all */
function logSet(id, meal) {
  const m = mealById(id);
  if (!m) return;
  const undos = m.items.map(it => {
    const live = it.src !== 'meal' && findFood(it.src, it.ref);
    const food = live || { cs: it.name, ...it.n };
    return logEntry({ food, src: it.src, ref: it.ref, g: it.g, meal, u: it.u || null, cnt: it.u ? it.cnt : null }, false, false).undo;
  });
  pushRecent('meal', id);
  save(); buzz(12); rerender();
  undoToast(`${m.name} → ${mealName(meal).toLowerCase()} (${en(mealTotals(m).kcal)} ${EU()})`, () => undos.reverse().forEach(f => f()));
}

function openSet(id) {
  const m = mealById(id);
  if (!m) return;
  let meal = addMeal;
  openSheet(`
    <h2>${esc(m.name)}</h2>
    <p class="sub">Moje jídlo · ${itemsTxt(m.items.length)}</p>
    <div class="meal-body">${m.items.map(it => `
      <div class="entry static"><span class="nm"><b>${esc(it.name)}</b><small>${esc(itLabel(it))}</small></span>
        <span class="kc">${en(itemN(it).kcal * it.g / 100)}</span></div>`).join('')}</div>
    <div class="segs">${MEALS.map(x => `<button data-meal="${x.k}" class="${x.k === meal ? 'on' : ''}">${x.n}</button>`).join('')}</div>
    <div class="nutri">${nutriBoxes(mealTotals(m))}</div>
    <button class="btn" id="setGo">Přidat vše do deníku</button>
    <button class="btn ghost" id="quickBtn"></button>
    <button class="btn ghost" id="setEdit">Upravit jídlo</button>`);
  $$('.sheet .segs button').forEach(b => b.onclick = () => {
    meal = b.dataset.meal;
    $$('.sheet .segs button').forEach(x => x.classList.toggle('on', x === b));
  });
  const ex = () => S.quick.find(q => q.src === 'meal' && q.ref === id);
  const paintQ = () => { $('#quickBtn').textContent = ex() ? '✕ Odebrat zkratku' : '⚡ Vytvořit zkratku'; };
  paintQ();
  $('#quickBtn').onclick = () => {
    const e = ex();
    S.quick = e ? S.quick.filter(q => q !== e) : [{ k: uid(), src: 'meal', ref: id, un: null, g: null }, ...S.quick].slice(0, 30);
    save(); renderChips(); paintQ(); toast(e ? 'Zkratka odebrána' : 'Zkratka vytvořena');
  };
  $('#setGo').onclick = () => { closeSheet(); logSet(id, meal); go('today'); };
  $('#setEdit').onclick = () => mealSheet(id);
}

/** editor for a Moje jídlo; `preset` = items taken from selected diary entries */
function mealSheet(id, preset, onDone) {
  const m0 = id ? mealById(id) : null;
  const items = structuredClone(m0 ? m0.items : preset || []);
  openSheet(`
    <h2>${m0 ? 'Upravit jídlo' : 'Nové Moje jídlo'}</h2>
    <p class="sub">Sadu potravin zapíšete jedním klepnutím. Když vyplníte hotovou váhu, stane se z jídla recept a zapisuje se po gramech nebo porcích.</p>
    <div class="card" style="margin:0">
      <label class="row"><span>Název</span><input autocomplete="off" id="mNm" type="text" value="${esc(m0?.name || '')}" placeholder="např. Snídaně všední" style="width:62%;text-align:left"></label>
    </div>
    <div class="items" id="mItems"></div>
    <div class="searchbar" style="padding:10px 0 0"><input id="mQ" type="search" placeholder="Přidat surovinu…" autocomplete="off"></div>
    <div class="mres" id="mRes"></div>
    <div class="card" style="margin:12px 0 0">
      <label class="row"><span>Hotová váha <small class="muted">(recept)</small></span><input autocomplete="off" id="mCook" type="number" inputmode="decimal" value="${m0?.cooked || ''}"><em>g</em></label>
    </div>
    <p class="hint" id="mTot"></p>
    <button class="btn" id="mSave">Uložit jídlo</button>
    ${m0 ? '<button class="btn danger" id="mDel">Smazat jídlo</button>' : ''}`);

  const tot = () => {
    const t = sumN(items.map(it => ({ n: itemN(it), g: it.g })));
    const c = parseFloat($('#mCook').value.replace(',', '.'));
    $('#mTot').innerHTML = items.length
      ? `Celkem <strong>${en(t.kcal)} ${EU()}</strong> · B ${r0(t.prot)} / S ${r0(t.carb)} / T ${r0(t.fat)} g` +
        (c > 0 ? ` · <strong>${en(t.kcal / c * 100)} ${EU()}</strong> na 100 g hotového` : '')
      : 'Zatím žádné suroviny.';
  };
  const paintItems = () => {
    const box = $('#mItems');
    box.hidden = !items.length;
    box.innerHTML = items.map((it, i) => `
      <div class="it"><span class="nm">${esc(it.name)}<small>${it.u ? `${r1(it.cnt)}× ${esc(it.u.n)} · ` : ''}${en(itemN(it).kcal * it.g / 100)} ${EU()}</small></span>
        <input autocomplete="off" type="number" inputmode="decimal" data-ig="${i}" value="${r1(it.g)}"><em>g</em>
        <button data-ix="${i}" aria-label="Odebrat">×</button></div>`).join('');
    $$('#mItems [data-ig]').forEach(inp => inp.onchange = () => {
      const v = parseFloat(String(inp.value).replace(',', '.'));
      const it = items[+inp.dataset.ig];
      if (v > 0) { it.g = v; delete it.u; delete it.cnt; }
      paintItems();
    });
    $$('#mItems [data-ix]').forEach(b => b.onclick = () => { items.splice(+b.dataset.ix, 1); paintItems(); });
    tot();
  };
  paintItems();
  $('#mCook').oninput = tot;

  const mq = $('#mQ'), box = $('#mRes');
  mq.oninput = () => {
    const hits = search(mq.value.trim(), { meals: false }).slice(0, 20);
    box.innerHTML = hits.map(h => resultRow(h.f, h.src)).join('');
    $$('#mRes .res').forEach(b => b.onclick = () => {
      const f = findFood(b.dataset.src, b.dataset.ref);
      if (!f) return;
      const u = unitsOf(b.dataset.src, b.dataset.ref).find(x => !x.auto);
      items.push({ src: b.dataset.src, ref: b.dataset.ref, name: f.cs, g: u ? u.g : (f.serving || 100), n: nutriOf(f),
        ...(u ? { u: { n: u.n, g: u.g }, cnt: 1 } : {}) });
      mq.value = ''; box.innerHTML = '';
      paintItems();
    });
  };

  $('#mSave').onclick = () => {
    const name = $('#mNm').value.trim();
    if (!name) return toast('Zadejte název');
    if (!items.length) return toast('Přidejte aspoň jednu surovinu');
    const c = parseFloat($('#mCook').value.replace(',', '.'));
    const rec = { id: m0 ? m0.id : 'm' + uid(), name, items, cooked: c > 0 ? c : null };
    if (m0) Object.assign(m0, rec); else S.meals.push(rec);
    onDone?.();
    save(); closeSheet(); rerender(); toast('Jídlo uloženo');
  };
  $('#mDel')?.addEventListener('click', () => {
    const i = S.meals.indexOf(m0);
    const qs = S.quick.filter(q => q.src === 'meal' && q.ref === m0.id);
    S.meals.splice(i, 1);
    S.quick = S.quick.filter(q => !qs.includes(q));
    save(); closeSheet(); rerender();
    undoToast('Jídlo smazáno', () => { S.meals.splice(i, 0, m0); S.quick.push(...qs); });
  });
}

/* ---------------------------------------------------------------- SCANNER */
const scEl = $('#scanner'), video = $('#cam');
let stream = null, scanning = false, detector = null;
const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'];

/* Browsers without their own barcode reader (every iPhone browser: Safari's engine has none,
   also Firefox) get ZXing compiled to WebAssembly (vendor/zxing, ~1 MB). It is loaded only
   there, at the first scan; the service worker keeps it for offline use afterwards. */
let zxing = null;
function loadZXing() {
  return zxing ||= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'vendor/zxing/zxing-reader.js';
    s.onload = ok;
    s.onerror = () => fail(new Error('zxing script'));
    document.head.appendChild(s);
  }).then(() => ZXingWASM.prepareZXingModule({
    overrides: {   // the library would fetch its .wasm from a public CDN: serve our own copy
      locateFile: (path, prefix) => path.endsWith('.wasm') ? new URL('vendor/zxing/zxing_reader.wasm', document.baseURI).href : prefix + path
    },
    fireImmediately: true
  })).catch(e => { zxing = null; e.zxing = true; throw e; });   // next scan tries again
}
const ZX_OPTS = { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'Code128'], tryHarder: true, maxNumberOfSymbols: 1 };
const zxCanvas = document.createElement('canvas');
/** same shape as BarcodeDetector: detect(video or image) → [{ rawValue }]
    ZXing needs bars about 3 px wide or more, so the camera runs at full HD for it and only the
    middle band of the frame (where the aiming box is, full width) is read: as fast as 720p whole. */
const zxDetector = {
  async detect(src) {
    const vid = !!src.videoWidth;
    const w = src.videoWidth || src.naturalWidth || src.width, h = src.videoHeight || src.naturalHeight || src.height;
    if (!w || !h) return [];
    const bh = vid ? Math.round(h * 0.6) : h, by = Math.round((h - bh) / 2);
    const k = Math.min(1, 1920 / Math.max(w, bh));
    zxCanvas.width = Math.round(w * k); zxCanvas.height = Math.round(bh * k);
    const ctx = zxCanvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, 0, by, w, bh, 0, 0, zxCanvas.width, zxCanvas.height);
    const res = await ZXingWASM.readBarcodes(ctx.getImageData(0, 0, zxCanvas.width, zxCanvas.height), ZX_OPTS);
    return res.filter(r => r.isValid && r.text).map(r => ({ rawValue: r.text, format: r.format }));
  }
};
async function getDetector() {
  if ('BarcodeDetector' in window) {
    // some desktop browsers have the API but no retail formats: fall through to ZXing there
    const ok = await BarcodeDetector.getSupportedFormats?.().then(f => f.includes('ean_13'), () => false) ?? true;
    if (ok) return new BarcodeDetector({ formats: NATIVE_FORMATS });
  }
  await loadZXing();
  return zxDetector;
}

async function openScanner() {
  try {
    const det = detector ? Promise.resolve(detector) : getDetector();
    det.catch(() => {});                 // handled below, after the camera
    const hd = !('BarcodeDetector' in window);           // the ZXing path wants more pixels per bar
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: hd ? 1920 : 1280 }, height: { ideal: hd ? 1080 : 720 } }
    });
    video.srcObject = stream;
    await video.play();
    scEl.hidden = false; scanning = true;
    $('#scanMsg').textContent = detector ? 'Namiřte na čárový kód' : 'Připravuji čtečku kódů…';
    detector = await det;
    if (!scanning) return;              // closed while the reader was loading
    $('#scanMsg').textContent = 'Namiřte na čárový kód';
    const track = stream.getVideoTracks()[0];
    if (track.getCapabilities?.().torch) {
      const tb = $('#torchBtn'); tb.hidden = false;
      let on = false;
      tb.onclick = () => { on = !on; track.applyConstraints({ advanced: [{ torch: on }] }); };
    }
    tick();
  } catch (e) {
    closeScanner();
    manualEntry(e.zxing ? 'Čtečku kódů se nepodařilo načíst (bez internetu to napoprvé nejde). Zadejte kód ručně.'
      : e.name === 'NotAllowedError'
      ? 'Přístup ke kameře byl odepřen. Povolte jej v nastavení stránky, nebo zadejte kód ručně.'
      : 'Kameru se nepodařilo spustit. Zadejte kód ručně.');
  }
}

function closeScanner() {
  scanning = false; scEl.hidden = true;
  stream?.getTracks().forEach(t => t.stop());
  stream = null; video.srcObject = null;
  $('#torchBtn').hidden = true;
}

async function tick() {
  if (!scanning) return;
  try {
    const codes = await detector.detect(video);
    if (codes.length) {
      const code = codes[0].rawValue.replace(/\D/g, '');
      if (code.length >= 8) { buzz(30); closeScanner(); handleBarcode(code); return; }
    }
  } catch {}
  requestAnimationFrame(() => setTimeout(tick, 120));
}

$('#scanOpen').onclick = openScanner;
$('#scanClose').onclick = closeScanner;
$('#manualBtn').onclick = () => { closeScanner(); manualEntry(); };

function manualEntry(note) {
  openSheet(`
    <h2>Čárový kód</h2>
    <p class="sub">${esc(note || 'Zadejte číslice pod čárovým kódem.')}</p>
    <div class="amt"><input autocomplete="off" id="codeIn" type="text" inputmode="numeric" placeholder="8594…" style="font-size:22px"></div>
    <button class="btn" id="codeGo">Vyhledat</button>`);
  $('#codeIn').focus();
  $('#codeGo').onclick = () => {
    const c = $('#codeIn').value.replace(/\D/g, '');
    if (c.length < 8) { toast('Neplatný kód'); return; }
    closeSheet(); handleBarcode(c);
  };
}

async function handleBarcode(code) {
  const cached = S.barcodes[code];
  if (cached) {
    if (cached.src === 'db') {
      const f = findFood('db', cached.ref) || findFood('custom', cached.ref);
      if (f) return openAdd(f, cached.srcKind || 'db', cached.ref);
    }
    if (cached.food) return openAdd(cached.food, 'off', code);
  }
  openSheet(`<h2>Hledám produkt…</h2><p class="sub">Kód ${esc(code)}</p>`);
  let p = null;
  try {
    const r = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json` +
      '?fields=product_name,product_name_cs,brands,nutriments,serving_size,quantity',
      { headers: { Accept: 'application/json' } });
    const j = await r.json();
    if (j.status === 1 && j.product) p = j.product;
  } catch { /* offline, blocked or not JSON: same as not found */ }
  const later = 'Opište hodnoty z obalu – příště se produkt načte sám, i bez internetu.';
  if (!p) return customSheet(null, '', code,
    `Kód ${esc(code)} není v Open Food Facts (nebo jste offline). ${later}`);
  const f = fromOFF(p, code);
  // a record with a name but no numbers (seen with Lidl products): say so, and go straight to the form
  if (f.kcal == null) return customSheet(null, (p.product_name_cs || p.product_name || '').trim(), code,
    `Produkt je v databázi Open Food Facts, ale bez nutričních hodnot. ${later}`);
  S.barcodes[code] = { food: f, ts: Date.now() };
  // the package's own portion becomes a piece ("plátek 15 g") the first time it is scanned
  const sv = parseServing(p.serving_size);
  if (sv && !S.units[fkey('off', code)]) S.units[fkey('off', code)] = [sv];
  save();
  openAdd(f, 'off', code);
}

/** Map an Open Food Facts product onto our per-100 g shape. */
function fromOFF(p, code) {
  const n = p.nutriments || {};
  let kcal = n['energy-kcal_100g'];
  if (kcal == null && n['energy_100g'] != null) kcal = n['energy_100g'] / 4.184;
  const num = v => (typeof v === 'number' && isFinite(v)) ? v : null;
  const sv = parseServing(p.serving_size);
  return {
    id: code,
    cs: (p.product_name_cs || p.product_name || 'Produkt ' + code).trim(),
    brand: (p.brands || '').split(',')[0].trim(),
    kcal: num(kcal), prot: num(n.proteins_100g), carb: num(n.carbohydrates_100g),
    fat: num(n.fat_100g), sat: num(n['saturated-fat_100g']), sug: num(n.sugars_100g),
    fib: num(n.fiber_100g), salt: num(n.salt_100g),
    serving: sv ? Math.round(sv.g) || null : null
  };
}

/** A barcode without data, attached to a database food instead of typing the label. */
function linkSheet(code) {
  openSheet(`
    <h2>Přiřadit kód k potravině</h2>
    <p class="sub">Kód ${esc(code)} – vyberte potravinu z databáze. Příště se načte sama, i bez internetu.</p>
    <div class="searchbar" style="padding:0 0 10px">
      <input id="bcQ" type="search" placeholder="Hledat v databázi…" autocomplete="off">
    </div>
    <div id="bcRes" style="max-height:44vh;overflow-y:auto"></div>
    <button class="btn ghost" id="bcCustom">Zpět – opsat hodnoty z obalu</button>`);
  const qi = $('#bcQ'), box = $('#bcRes');
  qi.focus();
  qi.oninput = () => {
    const hits = search(qi.value.trim(), { meals: false }).slice(0, 25);
    box.innerHTML = hits.map(h => resultRow(h.f, h.src)).join('');
    $$('#bcRes .res').forEach(b => b.onclick = () => {
      S.barcodes[code] = { src: 'db', srcKind: b.dataset.src, ref: b.dataset.ref, ts: Date.now() };
      save();
      const f = findFood(b.dataset.src, b.dataset.ref);
      toast('Kód přiřazen');
      openAdd(f, b.dataset.src, b.dataset.ref);
    });
  };
  $('#bcCustom').onclick = () => customSheet(null, '', code);
}

/* -------------------------------------------------------- CUSTOM FOODS */
/* Rows in the order every EU nutrition label prints them (Reg. 1169/2011, Annex XV),
   so a label is copied straight down. [input id, field, label, indented "z toho" row] */
const CFIELDS = [
  ['cFat', 'fat', 'Tuky'], ['cSat', 'sat', 'z toho nasycené', 1],
  ['cCarb', 'carb', 'Sacharidy'], ['cSug', 'sug', 'z toho cukry', 1],
  ['cFib', 'fib', 'Vláknina'], ['cProt', 'prot', 'Bílkoviny'], ['cSalt', 'salt', 'Sůl']
];
const CORDER = ['cNm', 'cKcal', ...CFIELDS.map(c => c[0]), 'cServ'];

/** What people type from a label: "2,8" "2.8" "< 0,5" "17 g" → number. Empty → null, junk → NaN. */
function numIn(v) {
  const s = String(v ?? '').replace(/\s+/g, '').replace(/^[<≤~]/, '').replace(/g$/i, '').replace(/,/g, '.');
  if (!s) return null;
  const n = Number(s);                  // Number, not parseFloat: "61g3" must not pass as 61
  return isFinite(n) && n >= 0 ? n : NaN;
}
const numOut = v => v == null ? '' : String(v).replace('.', ',');

/* Text of a nutrition table copied with the phone's camera (Circle to Search, Google Lens,
   iPhone). Row names come back in any order and in several languages, often all names first
   and all numbers after, so only the numbers are used: EU labels print them in a fixed order.
   Returns { energy: {v, unit}, rows, portion, tooMany } or null when it is not a table. */
const LROWS = CFIELDS.map(c => c[1]);                                   // fat sat carb sug fib prot salt
const LMISS = { fat: 9, sat: 2, carb: 9, sug: 2, fib: 1, prot: 6, salt: 3 };  // cost of a row missing; fibre is optional
function parseLabel(text) {
  const num = s => Number(s.replace(',', '.'));
  let t = String(text || '').replace(/\u00a0/g, ' ')
    .replace(/(?<=^|[\s(]|\d\s?g)[Oo]\s?g(?!\p{Ll})/gu, ' 0 g')                          // "Og" read for "0 g", also in "6,1 gOg"
    .replace(/\(?\s*8\s?400\s*kJ\s*\/\s*2\s?000\s*kcal\s*\)?/gi, ' ')                  // reference-intake footnote
    .replace(/(?:\b(?:na|per|pro|je|w|v|in|za)\s+|[\/øØ]\s*)100\s*(?:g|ml)\b/gi, ' ')   // "na 100 g", "ø/100 g"
    .replace(/\b100\s*(?:g|ml)\s*:/gi, ' ');
  const kcal = [...t.matchAll(/(\d{1,4}(?:[.,]\d+)?)\s*kcal/gi)].map(m => num(m[1]));
  const kj = [...t.matchAll(/(\d{2,5}(?:[.,]\d+)?)\s*kJ/gi)].map(m => num(m[1]));
  t = t.replace(/\d+(?:[.,]\d+)?\s*(?:kcal|kJ|k\/)/gi, ' ')                            // "k/" = kJ misread
    .replace(/\d+(?:[.,]\d+)?\s*%/g, ' ');                                               // % of reference intake
  const en0 = kcal.length ? { v: kcal[0], unit: 'kcal' } : kj.length ? { v: kj[0], unit: 'kj' } : null;
  // a second energy figure is the per-portion column: portion = its share of 100 g
  const e2 = (kcal.length ? kcal : kj)[1];
  let f = en0 && e2 ? e2 / en0.v : null;
  if (!(f >= 0.05 && f <= 10) || Math.abs(f - 1) < 0.02) f = null;
  // a value is a number with "g" after it, or one with a decimal comma. "g" may run straight into
  // the next word when the text lost its line breaks ("17 gSůl"), so only a lowercase letter ends it
  let vals = [...t.matchAll(/(\d+(?:[.,]\d+)?)\s*(g(?!\p{Ll}))?/gu)].filter(m => m[2] || /[.,]/.test(m[1])).map(m => num(m[1]));
  if (f) {                                       // drop each value that is the portion share of an earlier one
    const keep = [], used = new Set();
    for (const x of vals) {
      const i = keep.findIndex((a, k) => !used.has(k) && Math.abs(x - a * f) <= 0.051 + 0.03 * a * f);
      if (i >= 0) used.add(i); else keep.push(x);
    }
    vals = keep;
  }
  vals = vals.filter(x => x <= 100);             // net weight, "250 g": not a per-100 g value
  if (!en0 && vals.length < 3) return null;
  const out = { energy: en0, rows: {}, portion: f ? Math.round(f * 100) : null, tooMany: vals.length > 7 };
  if (!vals.length || out.tooMany) return out;
  // place the numbers into the rows in order, trying every way to skip rows the copy left out;
  // keep the placement that adds up (energy vs nutrients, sugars within carbs, saturates within fat)
  const eK = en0 ? (en0.unit === 'kj' ? en0.v / KJ : en0.v) : null;
  let best = null;
  const score = idx => {
    const r = {};
    idx.forEach((s, k) => r[LROWS[s]] = vals[k]);
    let c = LROWS.reduce((a, s) => a + (r[s] == null ? LMISS[s] : 0), 0);
    if (r.sat > r.fat) c += 10;
    if (r.sug > r.carb) c += 10;
    if (eK && r.fat != null && r.carb != null && r.prot != null) {
      const calc = 9 * r.fat + 4 * r.carb + 4 * r.prot + 2 * (r.fib || 0);
      const err = Math.abs(eK - calc) / Math.max(calc, 1);
      c += 5 * err + (err > 0.25 ? 8 : 0);
    } else c += 8;
    if (!best || c < best.c) best = { c, r };
  };
  const pick = (from, need, acc) => {
    if (!need) return score(acc);
    for (let i = from; i <= LROWS.length - need; i++) pick(i + 1, need - 1, [...acc, i]);
  };
  pick(0, vals.length, []);
  out.rows = best.r;
  return out;
}

/* typed values survive an accidental tap outside the sheet (not a reload) */
let cDraft = null;

function customSheet(existingId, presetName = '', linkCode = null, note = '') {
  const f = existingId ? S.custom.find(x => x.id === existingId) : null;
  const key = linkCode || 'new';
  presetName = presetName ? presetName[0].toUpperCase() + presetName.slice(1) : '';
  const d = !f && cDraft && cDraft.key === key && Date.now() - cDraft.ts < 30 * 60e3
    && (!presetName || !cDraft.v.cNm || cDraft.v.cNm === presetName) ? cDraft : null;
  let unit = d ? d.unit : S.energy;
  const init = id => {
    if (d) return d.v[id] || (id === 'cNm' ? presetName : '');
    if (id === 'cNm') return f ? f.cs : presetName;
    if (!f) return '';
    if (id === 'cKcal') return f.kcal != null ? String(en(f.kcal)) : '';
    if (id === 'cServ') return numOut(f.serving);
    return numOut(f[CFIELDS.find(c => c[0] === id)[1]]);
  };
  const num = id => `<input id="${id}" type="text" inputmode="decimal" enterkeyhint="${id === 'cServ' ? 'done' : 'next'}" autocomplete="off" value="${esc(init(id))}">`;
  const uName = u => u === 'kj' ? 'kJ' : 'kcal';
  openSheet(`
    <h2>${f ? 'Upravit potravinu' : 'Vlastní potravina'}</h2>
    ${note ? `<p class="note">${note}</p>` : ''}
    <p class="sub">Text tabulky zkopírujte fotoaparátem (Circle to Search, Google Lens nebo fotoaparát iPhonu) a vložte, nebo hodnoty na 100 g (u nápojů 100 ml) opište shora dolů, jak jsou na obalu. Jednotku energie přepnete klepnutím na ni.</p>
    <button type="button" class="btn ghost cpaste" id="cPaste">Vložit tabulku ze schránky</button>
    <p class="hint cgot" id="cGot" hidden></p>
    <form class="card cform" id="cForm" style="margin:12px 0 0" autocomplete="off">
      <label class="row"><span>Název</span><input id="cNm" type="text" enterkeyhint="next" autocapitalize="sentences" autocomplete="off" value="${esc(init('cNm'))}"></label>
      <div class="row"><span>Energie</span>${num('cKcal').replace('<input', '<input aria-label="Energie"')}<button type="button" class="ut" id="cEU" aria-label="Přepnout kcal / kJ">${uName(unit)}</button></div>
      ${CFIELDS.map(([id, , label, ind]) => `<label class="row${ind ? ' ind' : ''}"><span>${label}</span>${num(id)}<em>g</em></label>`).join('')}
      <label class="row"><span>Porce <small class="muted">nepovinné</small></span>${num('cServ')}<em>g</em></label>
    </form>
    <div class="cchk" id="cChk" hidden></div>
    <button class="btn" id="cSave">Uložit</button>
    ${linkCode ? '<button class="btn ghost" id="cLink">Přiřadit kód k potravině z databáze</button>' : ''}
    ${f ? '<button class="btn danger" id="cDel">Smazat potravinu</button>' : ''}`);

  const form = $('#cForm');
  const v = id => numIn($('#' + id).value);
  const stash = () => {
    if (f) return;
    cDraft = { key, ts: Date.now(), unit, v: Object.fromEntries(CORDER.map(id => [id, $('#' + id).value])) };
  };

  /* Catch copying slips before they land in the diary: energy from the nutrients with the
     label's own factors (fat 9, carbs 4, protein 4, fibre 2 kcal/g) against the energy typed. */
  const check = showNew => {
    const box = $('#cChk');
    const msgs = [];
    let swap = null;
    const fat = v('cFat'), carb = v('cCarb'), prot = v('cProt'), e = v('cKcal');
    const has = x => x != null && !Number.isNaN(x);      // careful: null >= 0 is true in JS
    const above = (a, b) => has(a) && has(b) && a > b;
    if (above(v('cSat'), fat)) msgs.push('Nasycené tuky jsou víc než tuky celkem.');
    if (above(v('cSug'), carb)) msgs.push('Cukry jsou víc než sacharidy celkem.');
    for (const [id, , label] of CFIELDS) if (v(id) > 100)
      msgs.push(`${label[0].toUpperCase() + label.slice(1)} ${numOut(v(id))} g – na 100 g potraviny to nejde.`);
    if (e > 0 && has(fat) && has(carb) && has(prot)) {
      const calc = 9 * fat + 4 * carb + 4 * prot + 2 * (v('cFib') || 0);
      const tol = Math.max(20, calc * 0.25);
      const asKcal = unit === 'kj' ? e / KJ : e, other = unit === 'kj' ? e : e / KJ;
      if (calc > 0 && Math.abs(asKcal - calc) > tol) {
        if (Math.abs(other - calc) <= tol) {
          swap = unit === 'kj' ? 'kcal' : 'kj';
          msgs.push(`Číslo ${r0(e)} odpovídá spíš ${uName(swap)}.`);
        } else {
          const shown = unit === 'kj' ? r0(calc * KJ) : r0(calc);
          msgs.push(`Z živin vychází asi ${shown} ${uName(unit)}, zadáno ${r0(e)} ${uName(unit)}. Zkontrolujte opsané hodnoty (občas nesedí už údaje na obalu).`);
        }
      }
    }
    // while a number is being typed, only clear warnings; new ones wait until the field is left
    if (!msgs.length) { box.hidden = true; return; }
    if (box.hidden && !showNew) return;
    box.innerHTML = msgs.map(m => `<p>${m}</p>`).join('')
      + (swap ? `<button type="button" id="cSwap">Přepnout na ${uName(swap)}</button>` : '');
    box.hidden = false;
    if (swap) $('#cSwap').onclick = () => setUnit(swap);
  };
  const setUnit = u => { unit = u; $('#cEU').textContent = uName(u); stash(); check(true); };
  $('#cEU').onclick = () => setUnit(unit === 'kj' ? 'kcal' : 'kj');

  /* ---- a nutrition table pasted as text fills every row at once */
  const prev = Object.fromEntries(CORDER.map(id => [id, $('#' + id).value]));
  const fill = r => {
    const got = [];
    if (r.energy) {
      $('#cKcal').value = numOut(r.energy.v); got.push('cKcal');
      unit = r.energy.unit; $('#cEU').textContent = uName(unit);
    }
    const anyRow = LROWS.some(k => r.rows[k] != null);
    if (anyRow) for (const [id, k] of CFIELDS) {
      $('#' + id).value = numOut(r.rows[k]);
      if (r.rows[k] != null) got.push(id);
    }
    if (anyRow && r.portion && !$('#cServ').value) { $('#cServ').value = String(r.portion); got.push('cServ'); }
    $$('#cForm input').forEach(i => { i.classList.remove('bad'); i.classList.toggle('got', got.includes(i.id)); });
    const empty = CFIELDS.filter(([id]) => !$('#' + id).value).map(c => c[2]);
    $('#cGot').textContent =
        r.tooMany ? 'V textu je víc čísel, než má tabulka řádků' + (r.energy ? ' – vyplnila se jen energie' : '') + '. Zkopírujte jen tabulku.'
      : !anyRow ? 'Z textu šla přečíst jen energie. Doplňte zbytek, nebo zkopírujte celou tabulku i s čísly.'
      : 'Vyplněno z textu – zkontrolujte hodnoty proti obalu.'
        + (r.energy ? '' : ' Energie se nenašla, doplňte ji.')
        + (empty.length ? ` Prázdné zůstalo: ${empty.join(', ')} – doplňte, pokud to na obalu je.` : '');
    $('#cGot').hidden = false;
    CORDER.forEach(id => prev[id] = $('#' + id).value);
    stash(); check(true);
    if (!$('#cNm').value.trim()) $('#cNm').focus();
    return got;
  };
  /** short text (a name, one number) pastes as usual; returns the filled field ids or null */
  const tryText = txt => {
    txt = String(txt || '').trim();
    if (txt.length < 25 && !txt.includes('\n')) return null;
    const r = parseLabel(txt);
    return r ? fill(r) : null;
  };
  // long-press → Vložit
  form.addEventListener('paste', ev => { if (tryText(ev.clipboardData?.getData('text'))) ev.preventDefault(); });
  // text inserted by the keyboard (e.g. its clipboard suggestion) instead of a paste
  form.addEventListener('beforeinput', ev => {
    if (ev.cancelable && ev.data && ev.data.length >= 25 && tryText(ev.data)) ev.preventDefault();
  });
  $('#cPaste').onclick = async () => {
    let txt = null;
    try { txt = await navigator.clipboard.readText(); } catch { /* not allowed or not supported */ }
    if (txt == null) return toast('Podržte prst v kterémkoli poli a zvolte Vložit');
    const r = parseLabel(txt);
    if (!r) return toast('Ve schránce není tabulka výživových hodnot');
    fill(r);
  };

  form.onsubmit = ev => ev.preventDefault();
  form.addEventListener('input', ev => {
    const el = ev.target;
    // last resort: a table that landed in a field anyway, its line breaks already stripped
    if (el.value.length >= 25 && (el.id !== 'cNm' || /\d\s*(?:kcal|kJ)/i.test(el.value))) {
      const before = prev[el.id];
      const got = tryText(el.value);
      if (got) { if (!got.includes(el.id)) { el.value = before; prev[el.id] = before; stash(); } return; }
    }
    el.classList.remove('bad', 'got');
    prev[el.id] = el.value;
    stash(); check(false);
  });
  form.addEventListener('change', () => check(true));
  // the keyboard's "next" key walks down the label; "done" on the last row just closes the keyboard
  form.addEventListener('keydown', ev => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    const nx = CORDER[CORDER.indexOf(ev.target.id) + 1];
    if (nx) $('#' + nx).focus(); else ev.target.blur();
  });
  if (d) check(true);
  if (!f) $(init('cNm') ? '#cKcal' : '#cNm').focus();
  $('#cLink')?.addEventListener('click', () => linkSheet(linkCode));

  $('#cSave').onclick = () => {
    const nm = $('#cNm').value.trim();
    const bad = CORDER.slice(1).filter(id => Number.isNaN(v(id)));
    bad.forEach(id => $('#' + id).classList.add('bad'));
    if (bad.length) { toast('Opravte zvýrazněná pole'); return; }
    const e0 = v('cKcal');
    if (!nm || e0 == null) { toast('Vyplňte název a energii'); $(nm ? '#cKcal' : '#cNm').focus(); return; }
    const rec = {
      id: f ? f.id : 'c' + uid(), cs: nm, kcal: unit === 'kj' ? r1(e0 / KJ) : e0,
      prot: v('cProt') ?? 0, carb: v('cCarb') ?? 0, fat: v('cFat') ?? 0,
      sug: v('cSug'), sat: v('cSat'), fib: v('cFib'), salt: v('cSalt'),
      serving: v('cServ')
    };
    if (f) Object.assign(f, rec); else S.custom.push(rec);
    if (linkCode) S.barcodes[linkCode] = { src: 'db', srcKind: 'custom', ref: rec.id, ts: Date.now() };
    cDraft = null;
    save(); closeSheet();
    toast('Uloženo');
    if (tab === 'settings') renderSettings(); else openAdd(rec, 'custom', rec.id);
  };
  $('#cDel')?.addEventListener('click', () => {
    S.custom = S.custom.filter(x => x.id !== f.id);
    save(); closeSheet(); renderSettings(); toast('Smazáno');
  });
}

/* ---------------------------------------------------------------- HISTORY */
function renderHistory() {
  const days = Object.keys(S.log).filter(d => S.log[d].length).sort().reverse();
  const last = [];
  for (let i = 13; i >= 0; i--) { const d = shiftDay(today(), -i); last.push({ d, t: totals(d).kcal }); }
  const max = Math.max(S.goal.kcal, ...last.map(x => x.t)) || 1;
  const logged = last.filter(x => x.t > 0);
  const avg = logged.length ? logged.reduce((a, x) => a + x.t, 0) / logged.length : 0;

  $('#statCard').innerHTML = `
    <h3>Posledních 14 dní</h3>
    <div class="sparks">${last.map(x => `<i class="${x.t ? (x.t > S.goal.kcal * 1.02 ? 'over' : 'ok') : ''}"
        style="height:${Math.max(2, x.t / max * 100)}%" title="${x.d}: ${en(x.t)} ${EU()}"></i>`).join('')}</div>
    <p class="hint">Průměr zapsaných dní: <strong>${en(avg)} ${EU()}</strong>
      ${avg ? `· ${avg > S.goal.kcal ? '+' : '−'}${en(Math.abs(avg - S.goal.kcal))} oproti cíli` : ''}</p>`;

  $('#histList').innerHTML = days.length ? days.map(d => {
    const t = totals(d), diff = t.kcal - S.goal.kcal;
    return `<button class="hrow" data-day="${d}">
      <span class="d">${dayLabel(d)}<small>${esc(d)} · ${entriesOf(d).length}× · B ${r0(t.prot)} / S ${r0(t.carb)} / T ${r0(t.fat)} g</small></span>
      <span class="v">${en(t.kcal)}<small class="${diff > 0 ? 'neg' : 'pos'}">${diff > 0 ? '+' : '−'}${en(Math.abs(diff))}</small></span>
    </button>`;
  }).join('') : '<div class="empty">Zatím žádné zapsané dny.</div>';

  $$('#histList [data-day]').forEach(b => b.onclick = () => { day = b.dataset.day; go('today'); });
}

/* --------------------------------------------------------------- SETTINGS */
function renderSettings() {
  const g = S.goal, p = S.profile;
  $('#enUnit').value = S.energy;
  $('#goalKcalU').textContent = EU();
  $('#goalKcal').value = en(g.kcal); $('#goalProt').value = g.prot;
  $('#goalCarb').value = g.carb; $('#goalFat').value = g.fat;
  $('#pSex').value = p.sex; $('#pAge').value = p.age; $('#pHt').value = p.ht;
  $('#pWt').value = p.wt; $('#pAct').value = p.act; $('#pGoal').value = p.adj;
  splitLine(); tdeeLine();

  $('#mealList').innerHTML = S.meals.map(m => `<button class="res" data-mid="${esc(m.id)}" style="margin-top:8px">
      <span class="nm"><b>${esc(m.name)}</b><small>${m.cooked ? 'recept' : 'sada'} · ${itemsTxt(m.items.length)}</small></span>
      <span class="kc">${en(mealTotals(m).kcal)} ${EU()}</span></button>`).join('');
  $$('#mealList [data-mid]').forEach(b => b.onclick = () => mealSheet(b.dataset.mid));

  $('#customList').innerHTML = S.custom.length
    ? S.custom.map(f => `<button class="res" data-cid="${esc(f.id)}" style="margin-top:8px">
        <span class="nm"><b>${esc(f.cs)}</b></span><span class="kc">${en(f.kcal)} ${EU()}</span></button>`).join('')
    : '';
  $$('#customList [data-cid]').forEach(b => b.onclick = () => customSheet(b.dataset.cid));

  $('#bkLine').textContent = S.lastBackup
    ? `Poslední záloha: ${new Date(S.lastBackup).toLocaleDateString('cs-CZ')}`
    : 'Zatím žádná záloha.';
  const dayCount = Object.keys(S.log).length;
  const bytes = new Blob([JSON.stringify(S)]).size;
  $('#dataStats').textContent =
    `${dayCount} zapsaných dní · ${S.meals.length} jídel · ${S.custom.length} vlastních potravin · ${Object.keys(S.barcodes).length} kódů · ${(bytes / 1024).toFixed(1)} kB`;
  $('#verLine').textContent = 'Kalorie 1.6.1 · ' + (FOODS.length || '…') + ' potravin načteno';
}

const splitLine = () => {
  const g = S.goal, kc = (g.prot * 4 + g.carb * 4 + g.fat * 9);
  $('#goalSplit').innerHTML = kc
    ? `Makra dávají <strong>${en(kc)} ${EU()}</strong>${g.kcal ? ` (${r0(kc / g.kcal * 100)} % cíle)` : ''} · ` +
      `B ${r0(g.prot * 4 / kc * 100)} % / S ${r0(g.carb * 4 / kc * 100)} % / T ${r0(g.fat * 9 / kc * 100)} %`
    : '';
};

['goalKcal', 'goalProt', 'goalCarb', 'goalFat'].forEach(id => {
  $('#' + id).onchange = e => {
    const v = Math.max(0, +e.target.value || 0);
    S.goal[id.replace('goal', '').toLowerCase()] = id === 'goalKcal' ? Math.round(enIn(v)) : v;
    save(); splitLine();
  };
});
$('#enUnit').onchange = e => { S.energy = e.target.value === 'kj' ? 'kj' : 'kcal'; save(); renderSettings(); };

function tdee() {
  const p = S.profile;
  const bmr = 10 * (+p.wt) + 6.25 * (+p.ht) - 5 * (+p.age) + (p.sex === 'm' ? 5 : -161);
  const maint = bmr * (+p.act);
  return { bmr, maint, target: maint * (1 + (+p.adj)) };
}
function tdeeLine() {
  const { bmr, maint, target } = tdee();
  $('#tdeeOut').innerHTML = isFinite(target)
    ? `Bazální metabolismus <strong>${en(bmr)}</strong> · udržení <strong>${en(maint)}</strong> · cíl <strong>${en(target)} ${EU()}</strong>`
    : 'Doplňte údaje výše.';
}
['pSex', 'pAge', 'pHt', 'pWt', 'pAct', 'pGoal'].forEach(id => {
  $('#' + id).onchange = e => {
    const map = { pSex: 'sex', pAge: 'age', pHt: 'ht', pWt: 'wt', pAct: 'act', pGoal: 'adj' };
    S.profile[map[id]] = e.target.value;
    save(); tdeeLine();
  };
});
$('#applyTdee').onclick = () => {
  const { target } = tdee();
  if (!isFinite(target)) return toast('Doplňte údaje');
  S.goal.kcal = r0(target);
  S.goal.prot = r0(1.8 * (+S.profile.wt));          // 1.8 g/kg
  S.goal.fat = r0(target * 0.28 / 9);                // 28 % energie
  S.goal.carb = r0(Math.max(0, (target - S.goal.prot * 4 - S.goal.fat * 9) / 4));
  save(); renderSettings(); toast('Cíl nastaven');
};

$('#newCustom').onclick = () => customSheet(null);
$('#newMeal').onclick = () => mealSheet(null);

$('#expBtn').onclick = backup;
$('#impBtn').onclick = () => $('#impFile').click();
$('#impFile').onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const j = JSON.parse(await file.text());
    if (!j.log) throw new Error('bad');
    if (!confirm('Nahradit současná data zálohou? Dnešní neuložené změny se ztratí.')) return;
    S = migrate(Object.assign(structuredClone(DEFAULTS), j));
    save(); renderSettings(); renderChips(); toast('Záloha obnovena');
  } catch { toast('Soubor se nepodařilo načíst'); }
  e.target.value = '';
};

/* Test/debug surface (used by tools/selftest.js). */
window.KT = {
  get S() { return S; }, get day() { return day; },
  search, findFood, handleBarcode, fromOFF, parseServing, parseLabel, totals, save, today, checkDay,
  zx: () => loadZXing().then(() => zxDetector), getDetector,
  skew: n => { skewDays = n; }, reload: () => { S = load(); }
};

/* -------------------------------------------------------------------- boot */
dbReady.then(() => { renderToday(); renderChips(); renderResults(''); });
renderToday();

if ('serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

// Android back button closes overlays (and the selection) before leaving the app
const selBar = $('#selBar');
history.replaceState({ v: 0 }, '');
addEventListener('popstate', () => {
  if (!scEl.hidden) { closeScanner(); history.pushState({ v: 1 }, ''); }
  else if (!sheetWrap.hidden) { closeSheet(); history.pushState({ v: 1 }, ''); }
  else if (sel) { sel = null; renderToday(); history.pushState({ v: 1 }, ''); }
  else if (tab !== 'today') { go('today'); history.pushState({ v: 1 }, ''); }
});
const guard = new MutationObserver(() => {
  if ((!sheetWrap.hidden || !scEl.hidden || !selBar.hidden) && history.state?.v !== 1) history.pushState({ v: 1 }, '');
});
guard.observe(sheetWrap, { attributes: true, attributeFilter: ['hidden'] });
guard.observe(scEl, { attributes: true, attributeFilter: ['hidden'] });
guard.observe(selBar, { attributes: true, attributeFilter: ['hidden'] });

})();
