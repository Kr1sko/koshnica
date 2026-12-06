"""Снимки на продуктите — от онлайн магазините на веригите, както Pazarko.

    python ingest/images.py                 # каквото е нужно (тежките източници — веднъж седмично)
    python ingest/images.py --force bulmag  # пусни източник наново, без значение кога е бил

Пише в data/v1/:
  images.json       {"верига|код": адрес на снимката} — това чете приложението (собствени + от друга верига);
  images-own.json   само собствените снимки на всяка верига (състоянието за следващия път);
  images-miss.json  кои продукти сме проверили и нямат снимка (да не питаме всеки ден);
  images-meta.json  кога е минал всеки източник.

Източници (всички публични, без вход; кодът на продукта в КЗП = кодът в магазина):
  kaufland  CDN по кода: kaufland.media.schwarz/is/image/schwarz/<код>_P
  metro     CDN по кода: cdn.metro-group.com/bg/bg_pim_<код>_01.png (или _02)
  bulmag    API на онлайн магазина (api.bulmag.org), поле number = код
  avanti    WooCommerce Store API, sku = код
  ebag      sitemap + страницата на продукта (JSON-LD sku = код)
  + брошурите на Kaufland и Lidl (brochures.py вече ги слага в images.json)

Веригите без онлайн магазин (Billa, Fantastico, Жанет, Лекси, Дар, СиБиЕс...) взимат снимката на
същия продукт от друга верига: същите думи (марка, вид) и същият грамаж. Само при сигурно съвпадение.
"""
from __future__ import annotations

import argparse
import gzip
import json
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from brochures import _nums, _phon, _size, _words  # noqa: E402  (същото сравнение на имена като при брошурите)

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36"
MISS_DAYS = 30  # продукт без снимка проверяваме пак след толкова дни
HEAVY_DAYS = 7  # bulmag и ebag (много заявки) — веднъж седмично


def req(url: str, timeout: int = 30, accept: str = "*/*") -> tuple[int, bytes, str]:
    r = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": accept, "Accept-Language": "bg-BG,bg;q=0.9"})
    try:
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            data = resp.read()
            if resp.headers.get("Content-Encoding") == "gzip":
                data = gzip.decompress(data)
            return resp.status, data, resp.headers.get("Content-Type", "")
    except urllib.error.HTTPError as e:
        return e.code, b"", ""
    except Exception:  # мрежа, таймаут
        return 0, b"", ""


def is_image(url: str) -> bool:
    status, data, ctype = req(url, timeout=20)
    return status == 200 and ctype.startswith("image/") and len(data) > 500


def parallel(fn, items, workers: int = 6):
    with ThreadPoolExecutor(workers) as ex:
        return list(ex.map(fn, items))


# ---------------------------------------------------------------- източници


def probe_cdn(chain: str, codes: list[str], urls) -> dict[str, str | None]:
    """За всеки код опитва адресите подред; връща първия, който е снимка."""

    def one(code: str):
        for u in urls(code):
            if is_image(u):
                return code, u
            time.sleep(0.05)
        return code, None

    out = dict(parallel(one, codes))
    print(f"  {chain:<9} проверени {len(codes):5}  със снимка {sum(1 for v in out.values() if v):5}")
    return out


def kaufland(codes):
    return probe_cdn("kaufland", codes, lambda c: [f"https://kaufland.media.schwarz/is/image/schwarz/{c}_P"])


def metro(codes):
    base = "https://cdn.metro-group.com/bg/bg_pim_{}_{:02d}.png?w=400&h=400&format=jpg&quality=80&dpi=72"
    return probe_cdn("metro", codes, lambda c: [base.format(c, 1), base.format(c, 2)])


def bulmag(codes):
    """Цялият каталог на онлайн магазина, по 30 на страница (~1100 страници)."""
    want = set(codes)
    found: dict[str, str] = {}
    status, data, _ = req("https://api.bulmag.org/api/main/products?page=1", accept="application/json")
    if status != 200:
        raise RuntimeError(f"bulmag: HTTP {status}")
    first = json.loads(data)
    # Отговорът е {"data": {"data": [...], "totalItems": N}} — слизаме до речника със списъка.
    def body(doc):
        while isinstance(doc, dict) and isinstance(doc.get("data"), dict):
            doc = doc["data"]
        return doc

    head = body(first)
    items_key = next((k for k in ("member", "hydra:member", "items", "data", "products") if k in head), None)
    total = head.get("totalItems") or head.get("hydra:totalItems") or 0
    pages = max(1, -(-int(total) // 30)) if total else 1200

    def page(n: int):
        if n == 1:
            return first
        for _ in range(3):
            s, d, _ = req(f"https://api.bulmag.org/api/main/products?page={n}", accept="application/json")
            if s == 200:
                return json.loads(d)
            time.sleep(2)
        return {}

    def items_of(doc):
        doc = body(doc)
        if isinstance(doc, list):
            return doc
        k = items_key or next((k for k in ("member", "hydra:member", "items", "data", "products") if k in doc), None)
        return doc.get(k, []) if k else []

    for n0 in range(1, pages + 1, 40):
        batch = parallel(page, range(n0, min(pages, n0 + 39) + 1), workers=4)
        empty = 0
        for doc in batch:
            its = items_of(doc)
            empty += not its
            for it in its:
                num = str(it.get("number") or "").strip()
                img = it.get("imageThumbnail") or it.get("image") or ""
                if num in want and img:
                    found[num] = img if img.startswith("http") else f"https://api.bulmag.org{img}"
        time.sleep(1)
        if empty == len(batch):
            break
    print(f"  bulmag    страници {pages:5}  намерени {len(found):5} от {len(want)}")
    return {c: found.get(c) for c in codes}


def avanti(codes):
    found: dict[str, str] = {}
    for i in range(0, len(codes), 80):
        part = codes[i : i + 80]
        url = f"https://avanti-bg.com/wp-json/wc/store/v1/products?per_page=100&sku={','.join(part)}"
        status, data, _ = req(url, accept="application/json")
        if status != 200:
            continue
        for p in json.loads(data):
            imgs = p.get("images") or []
            if p.get("sku") and imgs:
                found[str(p["sku"])] = imgs[0].get("thumbnail") or imgs[0].get("src")
        time.sleep(1)
    print(f"  avanti    проверени {len(codes):5}  със снимка {len(found):5}")
    return {c: found.get(c) for c in codes}


# Транслитерацията на eBag в адресите: х=kh, щ=shch, я=ia, ю=iu, ъ и ь отпадат, № = no.
_TR = dict(zip("абвгдежзийклмнопрстуфхцчшщъьюя",
               ["a", "b", "v", "g", "d", "e", "zh", "z", "i", "i", "k", "l", "m", "n", "o", "p", "r", "s", "t", "u",
                "f", "kh", "ts", "ch", "sh", "shch", "", "", "iu", "ia"]))


def _slug(s: str) -> str:
    s = "".join(_TR.get(ch, ch) for ch in s.lower().replace("№", " no "))
    s = "".join(ch for ch in unicodedata.normalize("NFKD", s) if not unicodedata.combining(ch))  # ö -> o
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def _flat(slug: str) -> str:
    """Без тиретата — „kaps-kh30“ и „kapskh30“ са едно и също."""
    return slug.replace("-", "")


def ebag(codes, catalog: dict[str, str]):
    """sitemap -> адрес по името (транслитерирано) -> страницата потвърждава кода (sku)."""
    status, data, _ = req("https://ebag.bg/sitemap_products_bg.xml", timeout=120)
    if status != 200:
        raise RuntimeError(f"ebag sitemap: HTTP {status}")
    xml = data.decode("utf-8", "replace")
    by_slug: dict[str, list[tuple[str, str]]] = defaultdict(list)  # ключ: адресът без тиретата
    for block in re.findall(r"<url>(.*?)</url>", xml, re.S):
        loc = re.search(r"<loc>([^<]+)</loc>", block)
        img = re.search(r"<image:loc>([^<]+)</image:loc>", block)
        if not loc:
            continue
        m = re.match(r"https://ebag\.bg/([^/]+)/(\d+)", loc[1])
        if m:
            by_slug[_flat(m[1])].append((loc[1], img[1] if img else ""))

    def one(code: str):
        name = catalog.get(code, "")
        # Адресът е името без грамажа („Банани - 1 кг“ -> banani), понякога с грамажа.
        cands = []
        for key in (_flat(_slug(re.split(r"\s+-\s+\d", name)[0])), _flat(_slug(name))):
            cands += [c for c in by_slug.get(key, []) if c not in cands]
        cands = cands[:4]
        for url, img in cands:
            s, d, _ = req(url)
            time.sleep(0.4)
            if s != 200:
                continue
            page = d.decode("utf-8", "replace")
            sku = re.search(r'"sku"\s*:\s*"([^"]+)"', page)
            if sku and sku[1].strip() == code:
                og = re.search(r'<meta[^>]+property="og:image"[^>]+content="([^"]+)"', page)
                pic = img or (og[1] if og else "")
                return code, re.sub(r"/\d+$", "/200", pic) or None
        return code, None

    out = dict(parallel(one, codes, workers=3))
    print(f"  ebag      проверени {len(codes):5}  със снимка {sum(1 for v in out.values() if v):5}")
    return out


SOURCES = {"kaufland": kaufland, "metro": metro, "bulmag": bulmag, "avanti": avanti, "ebag": ebag}
HEAVY = {"bulmag", "ebag"}


# ---------------------------------------------------------------- снимка от друга верига


# Думи за вариант: ако ги има само в едното име, това е друг продукт („Милка млечен“ ≠ „Милка с лешници“).
_VARIANT = [_phon(w) for w in (
    "лешник лешниц бадем фъстъ кокос какао шоко choco карамел ванил ягод малин боровин вишн череш праскова "
    "кайсия ябълк портокал лимон мента банан ананас манго интеграл пълнозърн integrale ръж овес овесен царевич "
    "ориз пшенич спелт безглут лактоз light лайт zero зеро био bio обезмасл овче козе бивол пилешк свинск "
    "телешк пуешк агнешк лют пикант чили люткав солен несолен пушен финосмл едросмл бял черен тъмен горчив "
    "розов розе червен бяло червено").split()]


def _variant(words: set[str]) -> bool:
    return any(w.startswith(v) for w in words for v in _VARIANT)


def by_name(catalog: list[dict], images: dict[str, str]) -> dict[str, str]:
    """Продукт без снимка взима снимката на същия продукт от друга верига.

    Сигурно съвпадение: еднакъв грамаж (±2%), еднакви числа в името (масленост, брой),
    поне 2 общи думи и поне 70% общи думи (Жакар) — „Кашкавал Ралица краве 200г“ ≈
    „200Г КАШКАВАЛ РАЛИЦА КРАВЕ“, но не и „... овче ...“.
    """
    def sig(p):
        sz = _size(p["n"])
        return sz, set(_words(p["n"])), _nums(p["n"])

    pool: dict[tuple, list] = defaultdict(list)
    for p in catalog:
        key = f"{p['c']}|{p['k']}"
        if key in images:
            sz, words, nums = sig(p)
            if sz and len(words) >= 2:
                pool[(sz[1], round(sz[0]))].append((words, nums, p["c"], images[key]))
    out = {}
    for p in catalog:
        key = f"{p['c']}|{p['k']}"
        if key in images:
            continue
        sz, words, nums = sig(p)
        if not sz or len(words) < 2:
            continue
        best, score = None, 0.0
        for q in pool.get((sz[1], round(sz[0])), []):
            qw, qn, qc, url = q
            if qc == p["c"] or qn != nums:
                continue
            common = len(words & qw)
            if common < 2 or _variant(words ^ qw):
                continue
            j = common / len(words | qw)
            if j > score:
                best, score = url, j
        if best and score >= 0.7:
            out[key] = best
    return out


# ---------------------------------------------------------------- main


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=HERE.parent / "data" / "v1")
    ap.add_argument("--force", nargs="*", default=[], choices=list(SOURCES))
    ap.add_argument("--only", nargs="*", choices=list(SOURCES))
    args = ap.parse_args()

    out = args.out
    catalog = json.loads((out / "catalog.json").read_text(encoding="utf-8"))
    load = lambda f, d: json.loads((out / f).read_text(encoding="utf-8")) if (out / f).exists() else d  # noqa: E731
    images: dict[str, str] = load("images-own.json", None) or load("images.json", {})
    # eBag няма размер 300 (връща празна картинка с логото си) — 200 е истинската снимка.
    images = {k: re.sub(r"(ebag\.bg/products/images/\d+)/\d+$", r"\1/200", v) for k, v in images.items()}
    miss: dict[str, str] = load("images-miss.json", {})
    meta: dict[str, str] = load("images-meta.json", {})

    now = datetime.now(timezone.utc)
    today = now.date().isoformat()
    recent_miss = (now - timedelta(days=MISS_DAYS)).date().isoformat()
    by_chain: dict[str, dict[str, str]] = defaultdict(dict)
    for p in catalog:
        by_chain[p["c"]][p["k"]] = p["n"]

    for src, fn in SOURCES.items():
        if args.only and src not in args.only:
            continue
        last = meta.get(src, "")
        if src in HEAVY and src not in args.force and last and last > (now - timedelta(days=HEAVY_DAYS)).isoformat():
            print(f"  {src:<9} пропуснат (минал на {last[:10]})")
            continue
        todo = [k for k in by_chain.get(src, {})
                if f"{src}|{k}" not in images and (src in args.force or miss.get(f"{src}|{k}", "") < recent_miss)]
        if not todo:
            print(f"  {src:<9} нищо ново")
            meta[src] = now.isoformat(timespec="seconds")
            continue
        try:
            got = fn(todo, by_chain[src]) if src == "ebag" else fn(todo)
        except Exception as e:
            print(f"  {src:<9} ГРЕШКА {e}", file=sys.stderr)
            continue
        for k, url in got.items():
            key = f"{src}|{k}"
            if url:
                images[key] = url
                miss.pop(key, None)
            else:
                miss[key] = today
        meta[src] = now.isoformat(timespec="seconds")

    own_images = dict(images)
    own = len(images)
    # Снимките от друга верига се правят наново всеки път (може да се появи точна снимка).
    borrowed = by_name(catalog, images)
    images = {**images, **borrowed}

    keys = {f"{p['c']}|{p['k']}" for p in catalog}
    have = sum(1 for k in keys if k in images)
    per = defaultdict(lambda: [0, 0])
    for p in catalog:
        per[p["c"]][1] += 1
        per[p["c"]][0] += f"{p['c']}|{p['k']}" in images
    print(f"Снимки: собствени {own}, от друга верига {len(borrowed)}; покрити {have} от {len(keys)} продукта "
          f"({100 * have // max(1, len(keys))}%)")
    print("  " + ", ".join(f"{c} {a * 100 // b}%" for c, (a, b) in sorted(per.items(), key=lambda x: -x[1][1])))

    dump = lambda f, v: (out / f).write_text(  # noqa: E731
        json.dumps(v, ensure_ascii=False, separators=(",", ":"), sort_keys=True), encoding="utf-8")
    dump("images-own.json", own_images)
    dump("images.json", images)
    dump("images-miss.json", miss)
    dump("images-meta.json", meta)


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    main()
