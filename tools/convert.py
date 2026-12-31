# -*- coding: utf-8 -*-
"""Convert the MZe NutriDatabaze CSV export (cp1250, semicolon-separated)
into a compact JSON array used by the app.

Usage: python tools/convert.py <csv path> <out json path>
"""
import csv, io, json, re, sys, unicodedata

# Source column -> short key used in the app
COLS = {
    "OrigFdCd": "id", "OrigFdNm": "cs", "EngFdNam": "en", "SciNam": "sci",
    "EDIBLE": "edible",
    "ENERC [kcal]": "kcal", "ENERC [kJ]": "kj",
    "FAT [g]": "fat", "FASAT [g]": "sat", "CHOT [g]": "carb",
    "SUGAR [g]": "sug", "FIBT [g]": "fib", "PROT [g]": "prot",
    "NACL [g]": "salt", "WATER [g]": "water",
}
NUM = {"edible","kcal","kj","fat","sat","carb","sug","fib","prot","salt","water"}

def num(v):
    """'-' and '' mean 'not measured' -> None. Handles '15,9' typos."""
    v = (v or "").strip()
    if v in ("", "-"):
        return None
    v = v.replace(",", ".")
    try:
        f = float(v)
    except ValueError:
        return None
    return round(f, 3)

def fold(s):
    """Diacritics-insensitive search key: 'Jahody' ~ 'jahody', 'čaj' ~ 'caj'."""
    s = unicodedata.normalize("NFKD", s.lower())
    return re.sub(r"[^a-z0-9 ]+", " ", "".join(c for c in s if not unicodedata.combining(c))).strip()

def clean(s):
    # cp1250 0xA0 (NBSP) is used as a plain space in this export
    return re.sub(r"\s+", " ", (s or "").replace("\xa0", " ")).strip()

def main(src, dst):
    text = open(src, "rb").read().decode("cp1250")
    rows = list(csv.DictReader(io.StringIO(text), delimiter=";"))
    # Header cells carry a leading space after the delimiter ("; OrigFdNm")
    out, skipped = [], 0
    for r in rows:
        r = {(k or "").strip(): v for k, v in r.items()}
        item = {}
        for src_col, key in COLS.items():
            v = r.get(src_col)
            item[key] = num(v) if key in NUM else clean(v)
        if not item["cs"] or item["kcal"] is None:
            skipped += 1
            continue
        item["q"] = fold(item["cs"] + " " + item["en"])   # search index
        if not item["sci"]:
            item.pop("sci")
        out.append(item)

    out.sort(key=lambda x: x["q"])
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(out)} foods written to {dst} (skipped {skipped})")
    print("sample:", json.dumps(out[0], ensure_ascii=False))

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
