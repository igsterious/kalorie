# Kalorie — kalorický deník (PWA)

Offline kalorický deník pro telefon. Potraviny: *Na základě dat z [NutriDatabaze.cz](http://www.nutridatabaze.cz/),
verze 11.26, ÚZEI, Praha* (1136 položek, součástí aplikace), čárové kódy
se dohledávají v Open Food Facts. **Všechna zapsaná data zůstávají v telefonu**
(localStorage) — nikam se neodesílají, není potřeba žádný účet.

## Co to umí

- deník po dnech a jídlech (snídaně / oběd / večeře / svačina), listování zpět
- kruh denní energie + pruhy bílkovin, sacharidů a tuků proti cíli
- vyhledávání bez diakritiky, česky i anglicky (`cesnek` → Česnek, `salmon` → Losos)
- skenování čárových kódů kamerou (zelené tlačítko **Skenovat** vedle hledání) → Open Food Facts;
  načtený produkt se uloží
  do telefonu, takže podruhé funguje i offline. Prohlížeče bez vlastní čtečky (všechny
  na iPhonu) dostanou ZXing ve WebAssembly: `vendor/zxing`, ~1 MB, stáhne se jen tam
  a jen při prvním skenu, pak funguje i offline
- neznámý kód (nebo prázdný záznam v Open Food Facts) rovnou otevře formulář vlastní
  potraviny; kód se k ní uloží. Jde ho i **přiřadit k položce z databáze**
- **kusy** u potravin (plátek, kus, porce…): zvážíš víc kusů najednou, appka spočítá průměr;
  porce z obalu naskenovaného produktu se uloží jako kus sama
- **zkratky**: potravina + množství, zapíše se jedním klepnutím, další klepnutí = 2×,
  podržení = úprava; každý zápis jde vrátit tlačítkem *Zpět*
- **Moje jídla**: sada potravin zapsaná najednou, nebo recept s hotovou váhou
- **výběr více položek** (podržet): kopírovat na jiný den/jídlo, přesunout, smazat, uložit jako jídlo
- **↺ Jako včera**: zkopíruje celé jídlo z posledního dne
- v přehledu přidávání: Moje jídla, „Často – oběd“, naposledy použité; nedávné výš ve vyhledávání
- **vlastní potraviny**: pole v pořadí jako na každém obalu v EU, desetinná čárka i tečka,
  energie v kJ nebo kcal, kontrola opsaných hodnot (energie vs. živiny, cukry vs. sacharidy);
  rozepsaný formulář přežije omylem zavřené okno; „Vytvořit…“ je i pod výsledky hledání
- **vložení tabulky jako textu**: text zkopírovaný fotoaparátem (Circle to Search, Google Lens,
  iPhone) vyplní všechna pole najednou; appka bere jen čísla v pevném pořadí EU tabulky,
  sloupec „na porci“ pozná podle druhé hodnoty energie a vybere rozložení, které sedí s energií
- přepínač **kJ / kcal**
- výpočet potřeby energie (Mifflin–St Jeor) a automatické rozdělení maker
- historie 14 dní + přehled všech zapsaných dnů
- záloha přes sdílení telefonu (Disk, e-mail…) nebo stažením; připomínka, když je záloha stará
- funguje **bez internetu** (service worker), instaluje se na plochu jako appka
- karta **Soukromí** v Nastavení: deník je jen v telefonu, žádné účty, reklamy ani měření
  návštěvnosti; ven jde jen číslo čárového kódu do Open Food Facts. Testy hlídají, že
  aplikace nic jiného mimo svůj web nenačítá

## Struktura

```
index.html  app.css  app.js      vlastní aplikace (bez frameworku, bez buildu)
data/foods.json                  převedená databáze (313 kB)
sw.js  manifest.webmanifest       offline režim + instalace na plochu
icons/                            ikony; source.jpg → python tools/icon_from_image.py
vendor/zxing/                     čtečka kódů pro iPhone (zxing-wasm 3.1.9, beze změn; viz README.txt)
tools/                            převodník dat, generátor ikon, testy (běží jen lokálně)
```

## Hosting: GitHub Pages

Appka je statická, GitHub Pages ji servíruje přímo z větve `main` (kořen
repozitáře). Kamera (`getUserMedia`) potřebuje HTTPS, což Pages mají.

- nová verze = commit + `git push`; Pages ji nasadí do minuty
- po změně jakéhokoli souboru zvyš `CACHE` v `sw.js`, jinak telefony nechají
  starou verzi z cache; novou verzi ukážou při druhém spuštění
- **adresu neměň** (název repozitáře ani účtu): deník každého uživatele je
  uložený v jeho telefonu a vázaný na adresu webu
- na adrese `*.github.io` sdílí všechny Pages weby účtu jedno úložiště
  prohlížeče; jiný projekt na stejném účtu proto nesmí volat
  `localStorage.clear()` ani mazat cizí cache

### Instalace v telefonu (Android, Chrome)

1. otevři adresu v Chromu
2. menu (⋮) → **Přidat na plochu** / *Install app*
3. při prvním skenu Chrome zeptá na přístup ke kameře → **Povolit**

Na iPhonu: Safari → Sdílet → *Přidat na plochu*. Safari nemá vlastní čtečku kódů
(BarcodeDetector), proto appka při prvním skenu načte ZXing; kdyby se to nepovedlo
(napoprvé bez internetu), nabídne ruční zadání kódu.

Po prvním spuštění appka funguje i v letadlovém režimu; online musíš být jen
při skenování kódu, který ještě nemáš uložený.

## Aktualizace databáze

Až ÚZEI vydá novou verzi exportu (stahuje se po registraci na nutridatabaze.cz):

```bash
python tools/convert.py cesta/k/NutriDatabaze-vXX-data-export.csv data/foods.json
```

Skript čte **cp1250** a opravuje čísla zapsaná s desetinnou čárkou.
Pak zvyš `CACHE` v `sw.js` (např. `kalorie-v7` → `v8`).

## Testy

Aplikace se testuje v prohlížeči (potřebuje běžící server):

```bash
python -m http.server 8765          # v kořeni projektu
```

- `python tools/runtest.py` — spustí `tools/selftest.html` v Playwright/Firefoxu:
  197 kontrol (vyhledávání, přepočty, záznamy, kusy, zkratky, Moje jídla,
  výběr více položek, kJ, přechod přes půlnoc, záloha, převod starých dat,
  formulář vlastní potraviny, neznámé kódy, vložení zkopírované tabulky,
  čtečka ZXing na kreslených kódech, skener s falešnou kamerou a žádný požadavek mimo web)
- `python tools/mkselftest.py` — po změně `index.html` znovu vytvoří `selftest.html`
- `tools/bctest.html` — skutečné volání Open Food Facts + fallback pro neznámý kód
- `tools/narrow.html` — kontrola rozvržení na 360 px

Výsledek se vypíše do stránky jako `RESULT:{…}`.

## Poznámky k datům

- Hodnoty jsou **na 100 g jedlého podílu**, tak jak je uvádí NutriDatabáze.
- Některé položky nemají změřené všechny živiny (chybí nasycené MK u 115,
  cukry u 178, sůl u 24 potravin) — v detailu se zobrazí `—` a do denního
  součtu se počítají jako nula.
- NutriDatabáze **neobsahuje čárové kódy** — jsou to obecné potraviny, ne
  konkrétní produkty. Proto skener míří do Open Food Facts a kódy si pamatuje.

## Licence dat

**Data o potravinách (`data/foods.json`) nejsou volná k dalšímu použití**:
patří ÚZEI a platí pro ně
[licenční podmínky NutriDatabaze.cz](https://www.nutridatabaze.cz/licencni-podminky-a-zpracovani-osobnich-udaju/).
Kdo je chce použít jinde, musí si je stáhnout přímo z nutridatabaze.cz.
Aplikace uvádí zdroj podle čl. 6: *Na základě dat z NutriDatabaze.cz, verze
11.26, ÚZEI, Praha*. Data z Open Food Facts (čárové kódy) jsou pod licencí ODbL.

Čtečka kódů ve `vendor/zxing`: zxing-wasm (MIT) a zxing-cpp (Apache 2.0), licence jsou
ve složce.
