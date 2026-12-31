/* Local only: it clears localStorage. */
if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) throw new Error('test page: runs only on a local server');
/* Headless smoke test: drives the real UI, prints RESULT:{json} into the DOM.
   Loaded by tools/selftest.html, which is index.html plus this file. */
(() => {
  const errs = [];
  addEventListener('error', e => errs.push('window.onerror: ' + (e.message || e.error)));
  addEventListener('unhandledrejection', e => errs.push('rejection: ' + e.reason));
  const origErr = console.error;
  console.error = (...a) => { errs.push('console.error: ' + a.join(' ')); origErr(...a); };

  const checks = [];
  const ok = (name, cond, info = '') => checks.push({ name, pass: !!cond, info: String(info).slice(0, 160) });
  const $ = s => document.querySelector(s);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const click = s => { const el = $(s); if (!el) throw new Error('missing ' + s); el.click(); };

  async function run() {
    localStorage.clear();
    await wait(400);                                   // let foods.json land

    ok('boot: no errors', errs.length === 0, errs.join(' | '));
    ok('today view rendered', $('#meals').children.length === 4);
    ok('ring shows 0', $('#kcalNow').textContent === '0', $('#kcalNow').textContent);

    // --- search --------------------------------------------------------
    click('.tabs button[data-tab="add"]');
    const q = $('#q');
    q.value = 'jahody'; q.dispatchEvent(new Event('input'));
    await wait(250);
    const hits = document.querySelectorAll('#results .res');
    ok('search "jahody" finds rows', hits.length > 0, hits.length + ' hits');
    ok('search hit is the right food', /Jahody/i.test(hits[0]?.textContent || ''), hits[0]?.textContent);

    // diacritics-insensitive
    q.value = 'cesnek'; q.dispatchEvent(new Event('input'));
    await wait(250);
    const g = document.querySelectorAll('#results .res');
    ok('fold: "cesnek" matches "Česnek"', /esnek/i.test(g[0]?.textContent || ''), g[0]?.textContent);

    // english term
    q.value = 'salmon'; q.dispatchEvent(new Event('input'));
    await wait(250);
    ok('english search works', document.querySelectorAll('#results .res').length > 0);

    // --- add an entry ---------------------------------------------------
    q.value = 'maslo'; q.dispatchEvent(new Event('input'));
    await wait(250);
    const row = [...document.querySelectorAll('#results .res')]
      .find(r => r.querySelector('b').textContent.trim() === 'Máslo');
    ok('found Máslo exactly', !!row);
    row.click();
    await wait(80);
    ok('sheet opened', !$('#sheetWrap').hidden);
    ok('default amount 100 g', $('#amt').value === '100', $('#amt').value);

    const kcal100 = +$('#nutri b').textContent;
    ok('Máslo = 753 kcal/100 g', kcal100 === 753, kcal100);

    const amt = $('#amt');
    amt.value = '20'; amt.dispatchEvent(new Event('input'));
    await wait(30);
    ok('20 g scales to 151 kcal', +$('#nutri b').textContent === 151, $('#nutri b').textContent);

    click('.segs button[data-meal="b"]');
    click('#okBtn');
    await wait(120);
    ok('sheet closed after add', $('#sheetWrap').hidden);
    ok('switched back to Dnes', !$('#view-today').hidden);
    ok('day total = 151 kcal', $('#kcalNow').textContent === '151', $('#kcalNow').textContent);

    const store = JSON.parse(localStorage.getItem('kalorie.v1'));
    const dayKey = Object.keys(store.log)[0];
    ok('persisted to localStorage', store.log[dayKey]?.length === 1, JSON.stringify(store.log[dayKey]?.[0] || {}));
    ok('stored in breakfast', store.log[dayKey][0].meal === 'b');
    ok('recent list updated', store.recent.length === 1);

    // --- edit + delete ---------------------------------------------------
    document.querySelector('#meals .entry').click();
    await wait(80);
    ok('edit sheet opens with 20 g', $('#amt').value === '20', $('#amt').value);
    $('#amt').value = '30'; $('#amt').dispatchEvent(new Event('input'));
    click('#okBtn');
    await wait(120);
    ok('edited total = 226 kcal', $('#kcalNow').textContent === '226', $('#kcalNow').textContent);

    document.querySelector('#meals .entry').click();
    await wait(80);
    click('#delBtn');
    await wait(80);
    ok('deleted -> 0 kcal', $('#kcalNow').textContent === '0', $('#kcalNow').textContent);

    // --- custom food ------------------------------------------------------
    click('.tabs button[data-tab="settings"]');
    await wait(60);
    click('#newCustom');
    await wait(60);
    $('#cNm').value = 'Testovací kaše';
    $('#cKcal').value = '250'; $('#cProt').value = '10';
    $('#cCarb').value = '40'; $('#cFat').value = '5';
    click('#cSave');
    await wait(120);
    ok('custom food saved', JSON.parse(localStorage.getItem('kalorie.v1')).custom.length === 1);
    $('#sheetWrap').hidden = true;

    // --- goal maths -------------------------------------------------------
    click('.tabs button[data-tab="settings"]');
    await wait(60);
    $('#pWt').value = '80'; $('#pWt').dispatchEvent(new Event('change'));
    $('#pHt').value = '180'; $('#pHt').dispatchEvent(new Event('change'));
    $('#pAge').value = '40'; $('#pAge').dispatchEvent(new Event('change'));
    click('#applyTdee');
    await wait(80);
    const s2 = JSON.parse(localStorage.getItem('kalorie.v1'));
    // Mifflin male 80kg/180cm/40y = 1730 BMR; x1.375 = 2378.75 -> 2379
    ok('TDEE goal applied', s2.goal.kcal === 2379, s2.goal.kcal);
    ok('protein goal 1.8 g/kg', s2.goal.prot === 144, s2.goal.prot);

    // --- history ----------------------------------------------------------
    click('.tabs button[data-tab="history"]');
    await wait(60);
    ok('history renders', $('#statCard').innerHTML.includes('Posledních 14'));

    // --- date roll --------------------------------------------------------
    click('.tabs button[data-tab="today"]');
    await wait(40);
    click('#dayPrev');
    await wait(40);
    ok('previous day label', $('#dayLabel').textContent === 'Včera', $('#dayLabel').textContent);

    // --- hit testing ----------------------------------------------------
    // el.click() ignores overlays, so assert what a *finger* would actually hit.
    const topAt = (x, y) => document.elementFromPoint(x, y);
    const inOverlay = el => !!(el && (el.closest('#sheetWrap') || el.closest('#scanner')));

    const stillShown = [...document.querySelectorAll('[hidden]')]
      .filter(el => getComputedStyle(el).display !== 'none')
      .map(el => el.tagName + '#' + el.id + '.' + el.className);
    ok('no [hidden] element is displayed', stillShown.length === 0, stillShown.join(' | '));

    const mid = topAt(innerWidth / 2, innerHeight / 2);
    ok('page centre is not under an overlay', !inOverlay(mid), mid && mid.className);
    const tabHit = topAt(innerWidth / 8, innerHeight - 18);
    ok('tab bar is tappable', !!(tabHit && tabHit.closest('.tabs')), tabHit && tabHit.className);
    const fabRect = $('#fabAdd').getBoundingClientRect();
    const fabHit = topAt(fabRect.x + fabRect.width / 2, fabRect.y + fabRect.height / 2);
    ok('FAB is tappable', fabHit === $('#fabAdd'), fabHit && fabHit.id);

    // with a sheet open the overlay *should* be on top, then release again
    $('#fabAdd').click();
    await wait(60);
    const q2 = $('#q'); q2.value = 'mleko'; q2.dispatchEvent(new Event('input'));
    await wait(250);
    document.querySelector('#results .res').click();
    await wait(100);
    const overMid = topAt(innerWidth / 2, innerHeight / 2);
    ok('open sheet does capture taps', inOverlay(overMid), overMid && overMid.className);
    document.querySelector('#sheetWrap .backdrop').click();
    await wait(100);
    ok('closed sheet releases taps', !inOverlay(topAt(innerWidth / 2, innerHeight / 2)));

    await v11();
    await v12();
    ok('no errors overall', errs.length === 0, errs.join(' | '));

    const fail = checks.filter(c => !c.pass);
    const out = document.createElement('pre');
    out.id = 'selftest';
    out.textContent = 'RESULT:' + JSON.stringify(
      { total: checks.length, failed: fail.length, fail, errs }, null, 1);
    document.body.appendChild(out);
    document.title = fail.length ? 'FAIL ' + fail.length : 'PASS ' + checks.length;
  }

  /* ================================================ v1.1 (stage 1) */
  const $$ = s => [...document.querySelectorAll(s)];
  const isoShift = n => { const d = new Date(); d.setDate(d.getDate() + n);
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const store = () => JSON.parse(localStorage.getItem('kalorie.v1'));
  const pe = (el, type) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true }));
  /** finger down, hold, lift, then the click the browser sends to whatever is there now */
  async function longPress(sel) {
    const el = $(sel); if (!el) throw new Error('missing ' + sel);
    pe(el, 'pointerdown'); await wait(560);
    pe(el.isConnected ? el : document.body, 'pointerup');
    ($(sel) || document.body).click();
    await wait(80);
  }
  const input = (sel, v, ev = 'input') => { const el = $(sel); el.value = v; el.dispatchEvent(new Event(ev)); };
  const tab = async t => { click(`.tabs button[data-tab="${t}"]`); await wait(60); };
  async function fresh(obj) {
    localStorage.clear();
    if (obj) localStorage.setItem('kalorie.v1', JSON.stringify(obj));
    KT.reload();
    $('#sheetWrap').hidden = true;
    await tab('today'); click('#dayLabel'); await wait(40);
  }
  async function openFood(q, name) {
    await tab('add');
    input('#q', q); await wait(250);
    const row = $$('#results .res').find(r => r.querySelector('b').textContent.startsWith(name));
    if (!row) throw new Error('no row ' + name);
    row.click(); await wait(80);
  }
  const closeSheet = async () => { $('#sheetWrap .backdrop').click(); await wait(60); };
  const ent = (ref, g, meal, extra = {}) => {
    const f = KT.findFood('db', ref);
    return { k: 'e' + Math.random().toString(36).slice(2), name: f.cs, src: 'db', ref, g, meal,
      n: { kcal: f.kcal, prot: f.prot, carb: f.carb, fat: f.fat, sat: f.sat, sug: f.sug, fib: f.fib, salt: f.salt },
      ts: Date.now(), ...extra };
  };
  const T = () => KT.today();

  async function v11() {
    // ---- Open Food Facts portion parsing (bug: "1 plátek (15 g)" was read as 1 g)
    const ps = KT.parseServing;
    ok('serving "1 plátek (15 g)"', JSON.stringify(ps('1 plátek (15 g)')) === '{"n":"plátek","g":15}', JSON.stringify(ps('1 plátek (15 g)')));
    ok('serving "2 plátky (25 g)" = 12.5 g each', ps('2 plátky (25 g)')?.g === 12.5 && ps('2 plátky (25 g)').n === 'plátky', JSON.stringify(ps('2 plátky (25 g)')));
    ok('serving "1,5 kus (37,5 g)" = 25 g', ps('1,5 kus (37,5 g)')?.g === 25, JSON.stringify(ps('1,5 kus (37,5 g)')));
    ok('serving "30 g" -> porce', ps('30 g')?.n === 'porce' && ps('30 g').g === 30);
    ok('serving "250 ml"', ps('250 ml')?.g === 250);
    ok('serving "1 slice" -> none', ps('1 slice') === null);
    const off = KT.fromOFF({ product_name: 'X', nutriments: { 'energy-kcal_100g': 100 }, serving_size: '1 plátek (15 g)' }, '123');
    ok('fromOFF serving = 15 g', off.serving === 15, off.serving);

    // ---- migration of a v1.0 store / backup
    const t0 = T();
    const v1 = {
      goal: { kcal: 2000, prot: 120, carb: 230, fat: 65 }, profile: { sex: 'm', age: 40, ht: 178, wt: 80, act: '1.375', adj: '0' },
      log: { [t0]: [ent('0128', 20, 'b')] }, custom: [], barcodes: {}, recent: [{ src: 'db', ref: '0128' }], fav: ['db:0128']
    };
    await fresh(v1);
    ok('migrate: favourite -> shortcut', KT.S.quick.length === 1 && KT.S.quick[0].ref === '0128' && KT.S.quick[0].g === null, JSON.stringify(KT.S.quick));
    ok('migrate: old fields kept', KT.S.fav.length === 1 && KT.S.log[t0].length === 1);
    ok('migrate: new fields present', KT.S.ver === 2 && KT.S.energy === 'kcal' && Array.isArray(KT.S.meals) && typeof KT.S.units === 'object');
    ok('old entry renders in grams', $('#meals .entry small')?.textContent === '20 g', $('#meals .entry small')?.textContent);
    ok('old entry total 151', $('#kcalNow').textContent === '151', $('#kcalNow').textContent);
    await tab('add');
    ok('migrated shortcut shown', $$('#chips .chip').length === 1);
    $('#chips .chip').click(); await wait(80);
    ok('amount-less shortcut opens the sheet', !$('#sheetWrap').hidden);
    await closeSheet();

    // ---- pieces
    await fresh();
    await openFood('maslo', 'Máslo');
    click('#uAdd'); await wait(30);
    input('#uNm', 'kostka'); input('#uCnt', '5'); input('#uG', '52');
    ok('piece hint shows average', $('#uHint').textContent === '1 kostka = 10.4 g', $('#uHint').textContent);
    click('#uSave'); await wait(40);
    ok('piece saved 10.4 g', KT.S.units['db:0128']?.[0]?.g === 10.4, JSON.stringify(KT.S.units));
    ok('piece selected, amount 1', $('#amt').value === '1' && $('#amtU').textContent === 'kostka', $('#amt').value + ' ' + $('#amtU').textContent);
    ok('grams shown under amount', $('#eq').textContent === '= 10.4 g', $('#eq').textContent);
    ok('1 kostka = 78 kcal', +$('#nutri b').textContent === 78, $('#nutri b').textContent);
    click('#quickBtn'); await wait(30);
    ok('shortcut created: 1× kostka', KT.S.quick.length === 1 && KT.S.quick[0].un === 'kostka' && KT.S.quick[0].cnt === 1, JSON.stringify(KT.S.quick));
    click('.sheet .step[data-step="1"]'); await wait(30);
    ok('+ counts pieces', $('#amt').value === '2' && $('#eq').textContent === '= 20.8 g', $('#amt').value + ' ' + $('#eq').textContent);
    click('.segs button[data-meal="b"]'); click('#okBtn'); await wait(120);
    let e0 = store().log[T()]?.[0];
    ok('entry stores grams + piece', e0?.g === 20.8 && e0.cnt === 2 && e0.u?.n === 'kostka', JSON.stringify(e0));
    ok('entry shows "2× kostka · 21 g"', $('#meals .entry small')?.textContent === '2× kostka · 21 g', $('#meals .entry small')?.textContent);
    $('#meals .entry').click(); await wait(80);
    ok('edit opens in pieces', $('#amt').value === '2' && $('#amtU').textContent === 'kostka');
    click('#unitRow [data-un=""]'); await wait(30);
    ok('switch to grams keeps weight', $('#amt').value === '20.8', $('#amt').value);
    click('#okBtn'); await wait(120);
    e0 = store().log[T()][0];
    ok('entry back to plain grams', e0.g === 20.8 && !e0.u && e0.cnt === undefined, JSON.stringify(e0));

    // ---- one-tap shortcut, count-up, undo, long press
    await tab('add');
    click('#mealPick [data-am="s"]'); await wait(30);
    ok('shortcut chip "1× kostka"', $('#chips .chip small')?.textContent === '1× kostka', $('#chips .chip small')?.textContent);
    $('#chips .chip').click(); await wait(60);
    let snack = store().log[T()].filter(e => e.meal === 's');
    ok('tap logs 1 piece into chosen meal', snack.length === 1 && snack[0].cnt === 1 && snack[0].g === 10.4, JSON.stringify(snack));
    ok('toast offers undo', !!$('#toastAct'));
    $('#chips .chip').click(); await wait(60);
    snack = store().log[T()].filter(e => e.meal === 's');
    ok('second tap counts up (2×), no new row', snack.length === 1 && snack[0].cnt === 2 && snack[0].g === 20.8, JSON.stringify(snack));
    click('#toastAct'); await wait(60);
    snack = store().log[T()].filter(e => e.meal === 's');
    ok('undo steps back to 1×', snack.length === 1 && snack[0].cnt === 1, JSON.stringify(snack));
    await longPress('#chips .chip');
    snack = store().log[T()].filter(e => e.meal === 's');
    ok('long press opens shortcut sheet', !$('#sheetWrap').hidden && $('#amtU').textContent === 'kostka');
    ok('long press does not log', snack.length === 1 && snack[0].cnt === 1, JSON.stringify(snack));
    await closeSheet();

    // ---- often eaten at this meal, recent first in search
    KT.S.log[isoShift(-2)] = [ent('0196', 50, 'b')];
    KT.S.log[isoShift(-3)] = [ent('0196', 50, 'b')];
    KT.save();
    input('#q', ''); click('#mealPick [data-am="b"]'); await wait(40);
    const home = $('#results').textContent;
    ok('"Často – snídaně" lists the roll', home.includes('Často – snídaně') && home.includes('Rohlík bílý'), home.slice(0, 120));
    const base = KT.search('rohlik');
    const pick = base[Math.min(2, base.length - 1)].f.id;
    KT.S.recent.unshift({ src: 'db', ref: pick });
    ok('recent food ranks first in search', KT.search('rohlik')[0].f.id === pick, base.map(h => h.f.id).join(','));

    // ---- multi-select on Today
    await fresh();
    const t1 = T(), y1 = isoShift(-1);
    KT.S.log[t1] = [ent('0128', 20, 'b'), ent('0196', 50, 'b'), ent('0305', 30, 'l')];
    KT.save(); await tab('today');
    const k0 = KT.S.log[t1][0].k, k1 = KT.S.log[t1][1].k;
    await longPress(`[data-edit="${k0}"]`);
    ok('long press selects', !$('#selBar').hidden && $$('#meals .entry.picked').length === 1, $$('#meals .entry.picked').length);
    ok('selection count "1 vybraná"', $('#selN').textContent === '1 vybraná', $('#selN').textContent);
    ok('FAB hidden while selecting', $('#fabAdd').hidden);
    $(`[data-edit="${k1}"]`).click(); await wait(40);
    ok('tap adds to selection', $('#selN').textContent === '2 vybrané', $('#selN').textContent);
    const cb = $('#selBar [data-act="copy"]').getBoundingClientRect();
    ok('action bar is tappable', document.elementFromPoint(cb.x + cb.width / 2, cb.y + cb.height / 2) === $('#selBar [data-act="copy"]'));
    const tb = document.elementFromPoint(innerWidth / 8, innerHeight - 18);
    ok('tab bar still tappable while selecting', !!(tb && tb.closest('.tabs')));
    click('#selBar [data-act="copy"]'); await wait(60);
    ok('copy defaults to yesterday', $(`.sheet [data-td="${y1}"]`)?.classList.contains('on'));
    click('#tGo'); await wait(80);
    ok('copied 2 entries to yesterday', store().log[y1]?.length === 2 && store().log[y1].every(e => e.meal === 'b'), JSON.stringify(store().log[y1]?.map(e => e.name)));
    ok('today unchanged, selection closed', store().log[t1].length === 3 && $('#selBar').hidden);
    await longPress(`[data-edit="${k0}"]`);
    click('#selBar [data-act="move"]'); await wait(60);
    click(`.sheet [data-td="${t1}"]`); click('.sheet [data-tm="d"]'); click('#tGo'); await wait(80);
    ok('moved to dinner', store().log[t1].find(e => e.k === k0)?.meal === 'd' && store().log[t1].length === 3);
    click('#toastAct'); await wait(60);
    ok('undo move', store().log[t1].find(e => e.k === k0)?.meal === 'b' && store().log[t1].length === 3, JSON.stringify(store().log[t1].map(e => e.meal)));
    click('#meals [data-pick="b"]'); await wait(40);
    ok('⋯ selects the whole meal', $('#selN').textContent === '2 vybrané');
    click('#selBar [data-act="del"]'); await wait(60);
    ok('delete selected', store().log[t1].length === 1);
    click('#toastAct'); await wait(60);
    ok('undo delete', store().log[t1].length === 3);
    click('#meals [data-pick="b"]'); await wait(40);
    click('#selBar [data-act="save"]'); await wait(60);
    ok('save opens meal editor with 2 items', $$('#mItems .it').length === 2);
    input('#mNm', 'Snídaně test'); click('#mSave'); await wait(80);
    const ml = store().meals;
    ok('Moje jídlo saved as a set', ml.length === 1 && ml[0].items.length === 2 && !ml[0].cooked, JSON.stringify(ml));
    ok('selection cleared after save', $('#selBar').hidden);

    // ---- "Jako včera" copies a whole meal from the last day it was eaten
    KT.S.log[t1] = KT.S.log[t1].filter(e => e.meal !== 'b'); KT.save(); await tab('today');
    const again = $('#meals [data-again="b"]');
    ok('"Jako včera" offered for empty breakfast', !!again && again.textContent.includes('včera'), again?.textContent);
    again.click(); await wait(60);
    ok('copied yesterday\'s breakfast', store().log[t1].filter(e => e.meal === 'b').length === 2);

    // ---- logging a set: from Add home, then as a shortcut
    await tab('add'); input('#q', ''); await wait(40);
    ok('"Moje jídla" on Add home', $('#results').textContent.includes('Moje jídla'));
    const setRow = $$('#results .res').find(r => r.textContent.includes('Snídaně test'));
    setRow.click(); await wait(80);
    ok('set sheet lists items', $$('.sheet .entry.static').length === 2);
    const nB = store().log[t1].filter(e => e.meal === 'b').length;
    click('.sheet .segs [data-meal="b"]'); click('#setGo'); await wait(80);
    ok('set logs each item', store().log[t1].filter(e => e.meal === 'b').length === nB + 2);
    await tab('add');
    $$('#results .res').find(r => r.textContent.includes('Snídaně test')).click(); await wait(80);
    click('#quickBtn'); await wait(30); await closeSheet();
    click('#mealPick [data-am="d"]'); await wait(20);
    const setChip = $$('#chips .chip').find(c => c.textContent.includes('Snídaně test'));
    ok('set shortcut chip', !!setChip && setChip.textContent.includes('celé jídlo'));
    setChip.click(); await wait(60);
    ok('set shortcut logs 2 items to dinner', store().log[t1].filter(e => e.meal === 'd').length === 2);
    click('#toastAct'); await wait(60);
    ok('one undo removes the whole set', store().log[t1].filter(e => e.meal === 'd').length === 0);

    // ---- recipe with cooked weight
    await tab('settings'); click('#newMeal'); await wait(60);
    input('#mNm', 'Guláš test');
    input('#mQ', 'maslo'); await wait(30);
    $$('#mRes .res').find(r => r.querySelector('b').textContent === 'Máslo').click(); await wait(30);
    input('#mItems [data-ig="0"]', '50', 'change'); await wait(20);
    input('#mQ', 'rohlik bily'); await wait(30);
    $$('#mRes .res').find(r => r.querySelector('b').textContent === 'Rohlík bílý').click(); await wait(30);
    input('#mCook', '500');
    ok('recipe total shown', $('#mTot').textContent.includes('728 kcal') && $('#mTot').textContent.includes('146 kcal'), $('#mTot').textContent);
    click('#mSave'); await wait(80);
    const rec = store().meals.find(m => m.name === 'Guláš test');
    ok('recipe saved with cooked weight', rec?.cooked === 500 && rec.items.length === 2 && rec.items[0].g === 50, JSON.stringify(rec));
    const rf = KT.findFood('meal', rec.id);
    ok('recipe = 145.5 kcal / 100 g', Math.round(rf.kcal * 10) / 10 === 145.5, rf.kcal);
    await openFood('gulas', 'Guláš test');
    ok('recipe opens in grams', $('#amt').value === '100' && +$('#nutri b').textContent === 146, $('#amt').value + ' ' + $('#nutri b').textContent);
    click('#unitRow [data-un="celé jídlo"]'); await wait(30);
    ok('whole-pot piece = 500 g', $('#eq').textContent === '= 500 g' && +$('#nutri b').textContent === 728, $('#eq').textContent);
    click('#unitRow [data-un=""]'); input('#amt', '350'); click('#okBtn'); await wait(120);
    const re = store().log[t1].find(e => e.src === 'meal');
    ok('recipe logged by grams', re?.g === 350 && Math.round(re.n.kcal * 10) / 10 === 145.5, JSON.stringify(re));

    // ---- kJ / kcal
    await tab('settings');
    input('#enUnit', 'kj', 'change'); await wait(30);
    ok('energy unit kJ', KT.S.energy === 'kj' && $('#goalKcalU').textContent === 'kJ');
    input('#goalKcal', '8368', 'change');
    ok('kJ goal stored as kcal', KT.S.goal.kcal === 2000, KT.S.goal.kcal);
    await tab('today');
    const kj = Math.round(KT.totals(t1).kcal * 4.184);
    ok('ring shows kJ', $('#kcalNow').textContent === String(kj) && $('#kcalGoal').textContent === '/ 8368 kJ', $('#kcalNow').textContent + ' ' + $('#kcalGoal').textContent);
    await tab('settings'); input('#enUnit', 'kcal', 'change'); await tab('today');
    ok('back to kcal', $('#kcalGoal').textContent === '/ 2000 kcal', $('#kcalGoal').textContent);

    // ---- overnight: a day left open must roll over
    KT.skew(1); KT.checkDay(); await wait(20);
    ok('open "today" rolls to the new day', KT.day === KT.today() && KT.day !== t1 && $('#dayLabel').textContent === 'Dnes');
    click('#dayPrev'); await wait(20);
    KT.skew(2); KT.checkDay(); await wait(20);
    ok('a browsed past day is left alone', KT.day === t1, KT.day);
    KT.skew(0); KT.checkDay(); click('#dayLabel'); await wait(20);
    ok('skew reset', KT.day === t1);

    // ---- backup reminder
    KT.S.log[isoShift(-6)] = [ent('0305', 30, 'l')];
    KT.S.lastBackup = 0; KT.S.nagSnooze = 0; KT.save(); await tab('today');
    ok('reminder when never backed up', !$('#nag').hidden && $('#nag').textContent.includes('zatím nemá zálohu'), $('#nag').textContent);
    click('#nagX'); await wait(20);
    ok('reminder snoozed', $('#nag').hidden && KT.S.nagSnooze > Date.now());
    KT.S.lastBackup = Date.now() - 8 * 864e5; KT.S.nagSnooze = 0; KT.save(); await tab('today');
    ok('reminder shows age', $('#nag').textContent.includes('před 8 dny'), $('#nag').textContent);
    await tab('settings'); click('#expBtn'); await wait(200);
    ok('backup records time', Date.now() - store().lastBackup < 5000 && $('#bkLine').textContent.startsWith('Poslední záloha'), $('#bkLine').textContent);
    await tab('today');
    ok('reminder gone after backup', $('#nag').hidden);

    const shown = $$('[hidden]').filter(el => getComputedStyle(el).display !== 'none').map(el => el.id || el.className);
    ok('v1.1: no [hidden] element is displayed', shown.length === 0, shown.join(' | '));
  }

  /* ================================================ v1.2: adding a new food */
  /** type a value the way a finger does: input while typing, change when the field is left */
  const typing = (sel, v) => { const el = $(sel); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
  const type = (sel, v) => { typing(sel, v); $(sel).dispatchEvent(new Event('change', { bubbles: true })); };
  const enter = sel => $(sel).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

  async function v12() {
    await fresh();
    await tab('settings'); click('#newCustom'); await wait(60);
    const ids = $$('#cForm input').map(i => i.id).join();
    ok('form follows the label order', ids === 'cNm,cKcal,cFat,cSat,cCarb,cSug,cFib,cProt,cSalt,cServ', ids);
    ok('number fields are text + decimal keypad', $$('#cForm input').slice(1).every(i => i.type === 'text' && i.inputMode === 'decimal'));
    ok('name field focused on open', document.activeElement === $('#cNm'), document.activeElement?.id);
    enter('#cNm');
    ok('Enter moves to energy', document.activeElement === $('#cKcal'), document.activeElement?.id);
    enter('#cSalt');
    ok('Enter on salt moves to portion', document.activeElement === $('#cServ'), document.activeElement?.id);

    // the kiwi label from the photo, typed the way it is printed
    const kiwi = { cNm: 'Kiwi plátky', cKcal: '343', cFat: '2,8', cSat: '0,1', cCarb: '65', cSug: '50', cFib: '17', cProt: '6,1', cSalt: '0' };
    for (const [id, val] of Object.entries(kiwi)) type('#' + id, val);
    ok('consistent label: no warning', $('#cChk').hidden, $('#cChk').textContent);
    typing('#cProt', '61');
    ok('no warning while still typing', $('#cChk').hidden);
    type('#cProt', '61');
    ok('slip 61 for 6,1 is flagged', !$('#cChk').hidden && $('#cChk').textContent.includes('Z živin vychází asi 563 kcal'), $('#cChk').textContent);
    typing('#cProt', '6,1');
    ok('warning clears as soon as it is fixed', $('#cChk').hidden);
    type('#cSug', '70');
    type('#cSug', '50'); type('#cFib', '170');
    ok('over 100 g names the field', $('#cChk').textContent.includes('Vláknina 170 g'), $('#cChk').textContent);
    type('#cFib', '17'); type('#cSug', '70');
    ok('sugars above carbs flagged', $('#cChk').textContent.includes('Cukry'), $('#cChk').textContent);
    type('#cSug', '50');
    type('#cKcal', '1447');
    ok('kJ typed as kcal: offer to switch', $('#cChk').textContent.includes('odpovídá spíš kJ') && !!$('#cSwap'), $('#cChk').textContent);
    click('#cSwap'); await wait(20);
    ok('switched to kJ, warning gone', $('#cEU').textContent === 'kJ' && $('#cChk').hidden);

    // an accidental tap outside keeps what was typed
    await closeSheet();
    click('#newCustom'); await wait(60);
    ok('draft back after accidental close', $('#cFat').value === '2,8' && $('#cKcal').value === '1447' && $('#cEU').textContent === 'kJ',
      $('#cFat').value + ' ' + $('#cKcal').value + ' ' + $('#cEU').textContent);
    type('#cSalt', '< 0,19');
    type('#cServ', 'abc');
    click('#cSave'); await wait(60);
    ok('junk refused and marked', $('#cServ').classList.contains('bad') && KT.S.custom.length === 0);
    type('#cServ', '25 g');
    ok('mark goes once corrected', !$('#cServ').classList.contains('bad'));
    click('#cSave'); await wait(100);
    const c = store().custom[0];
    ok('saved with decimal commas', c && c.fat === 2.8 && c.sat === 0.1 && c.prot === 6.1 && c.salt === 0.19 && c.serving === 25 && c.fib === 17, JSON.stringify(c));
    ok('kJ stored as kcal (1447 kJ = 345.8 kcal)', c && c.kcal === 345.8, c && c.kcal);
    await tab('settings');
    click('#newCustom'); await wait(60);
    ok('no stale draft after saving', $('#cNm').value === '' && $('#cFat').value === '' && $('#cEU').textContent === 'kcal');
    await closeSheet();
    $(`#customList [data-cid="${c.id}"]`).click(); await wait(60);
    ok('editing shows commas and kcal', $('#cFat').value === '2,8' && $('#cKcal').value === '346' && $('#cNm').value === 'Kiwi plátky',
      $('#cFat').value + ' ' + $('#cKcal').value);
    await closeSheet();

    // search: own food offered with and without hits, name carried over
    await tab('add'); input('#q', 'mango lidl'); await wait(250);
    ok('no hits: create offered', !!$('#mkCustom'));
    input('#q', 'jahody'); await wait(250);
    ok('hits: create still offered', $$('#results .res').length > 0 && !!$('#mkCustom'));
    click('#mkCustom'); await wait(60);
    ok('name from search, capitalised, cursor on energy', $('#cNm').value === 'Jahody' && document.activeElement === $('#cKcal'),
      $('#cNm').value + ' / ' + document.activeElement?.id);
    await closeSheet();

    // barcodes: an empty Open Food Facts record and an unknown code both open the form at once
    const realFetch = window.fetch;
    const fake = body => { window.fetch = async () => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }); };
    try {
      fake({ status: 1, product: { product_name: '', nutriments: {} } });
      await KT.handleBarcode('4056489064176'); await wait(60);
      ok('empty OFF record: says so', ($('.sheet .note')?.textContent || '').includes('bez nutričních hodnot'), $('.sheet .note')?.textContent);
      ok('…with the form already open', !!$('#cForm') && document.activeElement === $('#cNm'));
      // the Lidl label from the photo
      for (const [id, val] of Object.entries({ cNm: 'Lidl test', cKcal: '385', cFat: '3,9', cSat: '1,2', cCarb: '75,4', cSug: '43,4', cProt: '11,4', cSalt: '0,12' })) type('#' + id, val);
      ok('Lidl label passes the check', $('#cChk').hidden, $('#cChk').textContent);
      click('#cSave'); await wait(120);
      const lid = store().custom.find(x => x.cs === 'Lidl test');
      ok('barcode linked to the new food', !!lid && store().barcodes['4056489064176']?.ref === lid.id, JSON.stringify(store().barcodes));
      ok('add sheet opens for it', !$('#sheetWrap').hidden && !!$('#amt'));
      await closeSheet();
      window.fetch = async () => { throw new Error('offline'); };
      await KT.handleBarcode('4056489064176'); await wait(60);
      ok('next scan opens it, even offline', !!$('#amt') && $('.sheet').textContent.includes('Lidl test'));
      await closeSheet();
      fake({ status: 1, product: { product_name: 'Mango sušené', nutriments: {} } });
      await KT.handleBarcode('111'); await wait(60);
      ok('empty record: its name prefilled', $('#cNm').value === 'Mango sušené' && document.activeElement === $('#cKcal'), $('#cNm').value);
      await closeSheet();
      fake({ status: 0, status_verbose: 'product not found' });
      await KT.handleBarcode('8595678418278'); await wait(60);
      ok('unknown code: form opens at once', !!$('#cForm') && ($('.sheet .note')?.textContent || '').includes('není v Open Food Facts'));
      click('#cLink'); await wait(60);
      ok('…with a way to pick a database food', !!$('#bcQ') && $('.sheet h2').textContent.includes('Přiřadit'));
      click('#bcCustom'); await wait(60);
      ok('…and back to the form', !!$('#cForm'));
      await closeSheet();
    } finally { window.fetch = realFetch; }

    const shown = $$('[hidden]').filter(el => getComputedStyle(el).display !== 'none').map(el => el.id || el.className);
    ok('v1.2: no [hidden] element is displayed', shown.length === 0, shown.join(' | '));
  }

  addEventListener('load', () => run().catch(e => {
    const out = document.createElement('pre');
    out.id = 'selftest';
    out.textContent = 'RESULT:' + JSON.stringify(
      { crashed: String(e && e.stack || e), done: checks, errs }, null, 1);
    document.body.appendChild(out);
    document.title = 'CRASH';
  }));
})();
