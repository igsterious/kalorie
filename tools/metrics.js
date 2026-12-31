addEventListener('load', () => setTimeout(() => {
  const d = document.documentElement;
  const wide = [...document.querySelectorAll('*')]
    .map(el => ({ el, r: el.getBoundingClientRect() }))
    .filter(x => x.r.right > innerWidth + 0.5)
    .slice(0, 12)
    .map(x => `${x.el.tagName}.${x.el.className || ''}#${x.el.id || ''} right=${Math.round(x.r.right)} w=${Math.round(x.r.width)}`);
  const pre = document.createElement('pre');
  pre.textContent = 'RESULT:' + JSON.stringify({
    innerWidth, scrollWidth: d.scrollWidth, clientWidth: d.clientWidth,
    bodyScroll: document.body.scrollWidth, overflowing: wide
  }, null, 1);
  document.body.appendChild(pre);
}, 800));
