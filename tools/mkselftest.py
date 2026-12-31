"""Regenerate tools/selftest.html from index.html (base href, no manifest, + selftest.js)."""
import pathlib
root = pathlib.Path(__file__).resolve().parent.parent
s = (root / 'index.html').read_text(encoding='utf-8')
s = s.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<base href="/">', 1)
s = s.replace('<link rel="manifest" href="manifest.webmanifest">\n', '', 1)
s = s.replace('<script src="app.js"></script>', '<script src="app.js"></script>\n<script src="/tools/selftest.js"></script>', 1)
assert '/tools/selftest.js' in s and 'manifest' not in s.split('<body>')[0]
(root / 'tools' / 'selftest.html').write_text(s, encoding='utf-8', newline='\n')
print('selftest.html regenerated')
