/* Local only: it clears localStorage. */
if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) throw new Error('test page: runs only on a local server');
/* Barcode-path test: real Open Food Facts call through the app's own code. */
(() => {
  const log = [];
  const ok = (n, c, i = '') => log.push({ name: n, pass: !!c, info: String(i).slice(0, 200) });
  const wait = ms => new Promise(r => setTimeout(r, ms));

  addEventListener('load', async () => {
    await wait(500);
    const KT = window.KT;
    ok('debug hook present', !!KT);

    // 1. raw API reachability + CORS from a browser origin
    let p = null;
    try {
      const r = await fetch('https://world.openfoodfacts.org/api/v2/product/5449000000996.json?fields=product_name,brands,nutriments,serving_size');
      const j = await r.json();
      ok('OFF API reachable (CORS ok)', j.status === 1, 'status=' + j.status);
      p = j.product;
    } catch (e) { ok('OFF API reachable (CORS ok)', false, e.message); }

    // 2. mapping into our shape
    if (p) {
      const f = KT.fromOFF(p, '5449000000996');
      ok('maps a product name', !!f.cs, f.cs);
      ok('maps kcal/100 g', typeof f.kcal === 'number' && f.kcal > 0 && f.kcal < 900, f.kcal);
      ok('maps carbs', f.carb != null, f.carb);
    }

    // 3. full flow through handleBarcode -> add sheet
    localStorage.clear();
    try {
      await KT.handleBarcode('5449000000996');
      await wait(1500);
      const sheetOpen = !document.querySelector('#sheetWrap').hidden;
      ok('add sheet opened from barcode', sheetOpen,
         document.querySelector('#sheet h2')?.textContent);
      ok('barcode cached for offline reuse',
         !!JSON.parse(localStorage.getItem('kalorie.v1') || '{}').barcodes?.['5449000000996']);
    } catch (e) { ok('handleBarcode ran', false, e.message); }

    // 4. unknown barcode -> assign-to-database fallback
    try {
      document.querySelector('#sheetWrap').hidden = true;
      await KT.handleBarcode('0000000000000');
      await wait(2500);
      ok('unknown code offers DB assignment',
         !!document.querySelector('#bcQ'), document.querySelector('#sheet h2')?.textContent);
    } catch (e) { ok('unknown-code fallback', false, e.message); }

    const fail = log.filter(x => !x.pass);
    const pre = document.createElement('pre');
    pre.textContent = 'RESULT:' + JSON.stringify({ total: log.length, failed: fail.length, log }, null, 1);
    document.body.appendChild(pre);
  });
})();
