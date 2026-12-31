if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) throw new Error('test page: runs only on a local server');
/* Service-worker + manifest sanity. Writes results incrementally so a hang
   still shows how far it got. */
addEventListener('load', async () => {
  const pre = document.createElement('pre');
  pre.id = 'out';
  document.body.appendChild(pre);
  const log = [];
  const flush = () => { pre.textContent = 'RESULT:' + JSON.stringify(log); };
  const ok = (n, c, i = '') => { log.push([n, !!c, String(i).slice(0, 160)]); flush(); };
  flush();

  ok('secure context', isSecureContext);

  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    ok('register() resolved', true, reg.scope);

    // wait for an active worker without relying on .ready
    for (let i = 0; i < 40 && !navigator.serviceWorker.controller && !reg.active; i++) {
      await new Promise(r => setTimeout(r, 100));
    }
    ok('worker active', !!reg.active, reg.active ? reg.active.state : 'none');

    for (let i = 0; i < 40; i++) {
      if ((await caches.keys()).includes('kalorie-v1')) break;
      await new Promise(r => setTimeout(r, 100));
    }
    const names = await caches.keys();
    ok('cache created', names.includes('kalorie-v1'), names.join(','));

    if (names.includes('kalorie-v1')) {
      const c = await caches.open('kalorie-v1');
      const keys = (await c.keys()).map(r => new URL(r.url).pathname);
      ok('app shell cached', keys.some(k => k.endsWith('app.js')), keys.length + ' entries');
      ok('food database cached', keys.some(k => k.includes('foods.json')));
      ok('css cached', keys.some(k => k.endsWith('app.css')));
      // the real test: can the cache serve the DB with no network?
      const hit = await c.match('/data/foods.json', { ignoreSearch: true });
      const arr = hit ? await hit.json() : null;
      ok('cached DB is complete', Array.isArray(arr) && arr.length === 1136, arr ? arr.length : 'miss');
    }
  } catch (e) { ok('service worker path', false, e.message); }

  try {
    const m = await (await fetch('/manifest.webmanifest')).json();
    ok('manifest parses', !!m.name, m.name);
    ok('icons 192+512', m.icons.some(i => i.sizes === '192x192') && m.icons.some(i => i.sizes === '512x512'));
    ok('maskable icon', m.icons.some(i => i.purpose === 'maskable'));
    ok('standalone', m.display === 'standalone');
  } catch (e) { ok('manifest parses', false, e.message); }

  document.title = 'DONE ' + log.filter(x => !x[1]).length;
});
