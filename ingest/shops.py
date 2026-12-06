"""Пълните каталози на веригите с онлайн магазин — всички артикули, не само основните от КЗП.

kolkostruva.bg (КЗП) покрива по закон само ~100 основни вида стоки (мляко, хляб, месо, олио...).
Солети, чипс, барчета и т.н. ги няма там. Веригите с онлайн магазин показват целия си асортимент:

  bulmag  API на онлайн магазина (api.bulmag.org) — ~32 000 артикула, всеки ден
  avanti  WooCommerce Store API (avanti-bg.com) — ~2 300, всеки ден
  metro   онлайн магазинът (shop.metro.bg, търсене + детайли) — ~11 000, всеки ден
  ebag    sitemap + страницата на продукта (JSON-LD) — ~20 000; всеки ден се обновяват
          новите и най-старите (--ebag-budget), така всеки продукт се опреснява поне веднъж седмично

Кодът на продукта е същият като в КЗП (number / sku), затова продукт от КЗП не се дублира —
там остава цената по градове от КЗП. Новите продукти:
  catalog.json       + {"c","k","n","g":0,"p","t"}   (t = категорията в магазина, за раздела)
  prices/shops.json  {"c","k","p","s"?,"nt":1}       (цена за цялата верига; ползва се в градовете с обект)
  images-own.json    + снимките им
  shops-ebag.json    състоянието на eBag (за следващото пускане)

    python ingest/shops.py [--only bulmag avanti ebag] [--ebag-budget 4000]
"""
from __future__ import annotations

import argparse
import html
import json
import os
import re
import sys
import time
import urllib.parse
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from images import parallel, req  # noqa: E402


def _num(v) -> float | None:
    try:
        x = float(str(v).replace(",", "."))
    except (TypeError, ValueError):
        return None
    return x if x > 0 else None


# ---------------------------------------------------------------- BulMag


def bulmag() -> list[dict]:
    def page(n: int):
        for _ in range(3):
            s, d, _ = req(f"https://api.bulmag.org/api/main/products?page={n}", accept="application/json")
            if s == 200:
                doc = json.loads(d)
                while isinstance(doc, dict) and isinstance(doc.get("data"), dict):
                    doc = doc["data"]
                return doc
            time.sleep(2)
        return {}

    first = page(1)
    total = int(first.get("totalItems") or 0)
    pages = max(1, -(-total // 30))
    out: list[dict] = []
    for n0 in range(1, pages + 1, 40):
        docs = [first] if n0 == 1 else []
        docs += parallel(page, range(max(n0, 2), min(pages, n0 + 39) + 1), workers=4)
        for doc in docs:
            for it in doc.get("data", []) if isinstance(doc, dict) else []:
                k, name, p = str(it.get("number") or "").strip(), (it.get("name") or "").strip(), _num(it.get("price"))
                if not (k and name and p):
                    continue
                if (it.get("measure") or "").upper() == "КГ" and not re.search(r"\bкг\b", name, re.I):
                    name += " кг"  # цената е на килограм
                row = {"c": "bulmag", "k": k, "n": name, "p": round(p, 2), "t": it.get("productTypeName") or ""}
                s = _num(it.get("promoPrice"))
                if s and s < p - 0.004:
                    row["s"] = round(s, 2)
                if it.get("imageThumbnail"):
                    row["img"] = it["imageThumbnail"]
                out.append(row)
        time.sleep(1)
    print(f"  bulmag    {len(out):6} артикула ({pages} страници)")
    return out


# ---------------------------------------------------------------- Avanti


def avanti() -> list[dict]:
    out: list[dict] = []
    n = 1
    while True:
        s, d, _ = req(f"https://avanti-bg.com/wp-json/wc/store/v1/products?per_page=100&page={n}", accept="application/json")
        if s != 200:
            break
        items = json.loads(d)
        if not items:
            break
        for it in items:
            pr = it.get("prices") or {}
            div = 10 ** int(pr.get("currency_minor_unit") or 2)
            reg, cur = _num(pr.get("regular_price")), _num(pr.get("price"))
            k, name = str(it.get("sku") or "").strip(), html.unescape(it.get("name") or "").strip()
            if not (k and name and (reg or cur)):
                continue
            p = (reg or cur) / div
            row = {"c": "avanti", "k": k, "n": name, "p": round(p, 2),
                   "t": " ".join(html.unescape(c.get("name", "")) for c in it.get("categories") or [])}
            if cur and reg and cur < reg:
                row["s"] = round(cur / div, 2)
            imgs = it.get("images") or []
            if imgs:
                row["img"] = imgs[0].get("thumbnail") or imgs[0].get("src")
            out.append(row)
        n += 1
        time.sleep(0.5)
    print(f"  avanti    {len(out):6} артикула")
    return out


# ---------------------------------------------------------------- eBag


def ebag(state: dict, budget: int) -> list[dict]:
    """state: {id: {"k","n","p","img","t","d"}}; връща всички актуални продукти от state."""
    s, d, _ = req("https://ebag.bg/sitemap_products_bg.xml", timeout=180)
    if s != 200:
        raise RuntimeError(f"ebag sitemap: HTTP {s}")
    xml = d.decode("utf-8", "replace")
    urls = {m[2]: m[1] for m in re.finditer(r"<loc>(https://ebag\.bg/[^/<]+/(\d+))</loc>", xml)}
    for gone in set(state) - set(urls):
        del state[gone]
    todo = [i for i in urls if i not in state]
    todo += sorted((i for i in urls if i in state), key=lambda i: state[i].get("d", ""))
    todo = todo[:budget]
    today = datetime.now(timezone.utc).date().isoformat()

    def one(pid: str):
        st, body, _ = req(urls[pid])
        time.sleep(0.3)
        if st != 200:
            return pid, None
        page = body.decode("utf-8", "replace")
        for block in re.findall(r'<script type="application/ld\+json">(.*?)</script>', page, re.S):
            try:
                doc = json.loads(block)
            except ValueError:
                continue
            if doc.get("@type") != "Product":
                continue
            offer = doc.get("offers") or {}
            if isinstance(offer, list):
                offer = offer[0] if offer else {}
            p = _num(offer.get("price"))
            k = str(doc.get("sku") or "").strip()
            if not (p and k and doc.get("name")):
                return pid, None
            imgs = doc.get("image") or []
            img = imgs[0] if isinstance(imgs, list) and imgs else imgs if isinstance(imgs, str) else ""
            # Размер 300/500/600 връща празна картинка с логото на eBag; 200 е истинската.
            img = re.sub(r"/\d+$", "/200", img) if img else ""
            return pid, {"k": k, "n": html.unescape(doc["name"]).strip(), "p": round(p, 2), "img": img,
                         "t": doc.get("category") or "", "d": today}
        return pid, {"d": today}  # без цена (напр. изчерпан) — пак отбелязваме, че е проверен

    got = parallel(one, todo, workers=4)
    fresh = 0
    for pid, row in got:
        if row is None:
            continue
        if "k" in row:
            fresh += 1
            state[pid] = row
        elif pid in state:
            state[pid]["d"] = today
        else:
            state[pid] = row
    out = [{"c": "ebag", **{x: v for x, v in r.items() if x != "d"}} for r in state.values() if "k" in r]
    print(f"  ebag      {len(out):6} артикула (проверени днес {len(todo)}, с цена {fresh}; общо в sitemap {len(urls)})")
    return out


# ---------------------------------------------------------------- Metro


METRO = "https://shop.metro.bg"
METRO_STORE = "00010"  # цените в Metro са еднакви за страната; онлайн магазинът иска обект


def metro() -> list[dict]:
    """Онлайн магазинът (shop.metro.bg): търсене „*“ -> идентификатори, после детайли по 25 наведнъж.
    Кодът в КЗП е номерът в снимката (bg_pim_<код>_01) — така не дублираме продуктите от КЗП."""
    # Търсенето връща най-много ~3000 резултата, затова вървим по категориите (filter=category:<ключ>).
    def search(cat: str | None, page: int, rows: int = 250) -> dict:
        f = f"&filter=category%3A{urllib.parse.quote(cat)}" if cat else ""
        for _ in range(3):
            st, d, _ = req(f"{METRO}/searchdiscover/articlesearch/search?storeId={METRO_STORE}&language=bg-BG"
                           f"&country=BG&query=*&rows={rows}&page={page}{f}", accept="application/json")
            if st == 200:
                time.sleep(0.4)
                return json.loads(d)
            time.sleep(2)
        return {}

    ids: list[str] = []

    def take(cat: str, amount: int):
        pages = -(-amount // 250)
        for page in range(1, pages + 1):
            doc = search(cat, page)
            ids.extend(doc.get("resultIds", []))

    def walk(key: str, node: dict):
        kids = node.get("children") or {}
        if int(node.get("amounts") or 0) <= 2900 or not kids:
            take(key, int(node.get("amounts") or 0))
        else:
            for k, v in kids.items():
                walk(k, v)

    tree = search(None, 1, rows=1).get("categorytree") or {}
    for k, v in (tree.get("children") or {}).items():
        walk(k, v)
    ids = [i[:-4] if i.startswith("BTY-X") and len(i) > 4 and i[-4:].isdigit() else i for i in ids]
    ids = list(dict.fromkeys(ids))

    def batch(part: list[str]):
        q = "&".join(f"ids={i}" for i in part)
        for _ in range(3):
            st, d, _ = req(f"{METRO}/evaluate.article.v1/betty-articles?country=BG&locale=bg-BG&storeIds={METRO_STORE}"
                           f"&{q}&details=false", accept="application/json")
            if st == 200:
                time.sleep(0.3)
                return json.loads(d).get("result", {})
            time.sleep(2)
        return {}

    out: list[dict] = []
    for res in parallel(batch, [ids[i : i + 25] for i in range(0, len(ids), 25)], workers=3):
        for art in res.values():
            for var in (art.get("variants") or {}).values():
                for b in (var.get("bundles") or {}).values():
                    name = (b.get("description") or var.get("description") or "").strip()
                    price = None
                    for store in (b.get("stores") or {}).values():
                        modes = (store.get("possibleDeliveryModes") or {})
                        for mode in ("PICKUP", "DELIVERY"):
                            for ft in ((modes.get(mode) or {}).get("possibleFulfillmentTypes") or {}).values():
                                price = price or ft.get("sellingPriceInfo")
                    if not (name and price and _num(price.get("grossPrice"))):
                        continue
                    img = b.get("imageUrlL") or var.get("imageUrlL") or ""
                    m = re.search(r"bg_pim_(\d+)_\d+", img)
                    k = m[1] if m else f"{art.get('articleId', {}).get('articleNumber', '')}/{b.get('bundleId', {}).get('bundleNumber', '')}"
                    cur = _num(price.get("grossPrice"))
                    was = _num(price.get("grossStrikeThrough"))
                    if (b.get("isWeightArticle") or "").upper() not in ("", "NON_WEIGHT") and not re.search(r"\bкг\b", name, re.I):
                        name += " кг"
                    row = {"c": "metro", "k": k, "n": name, "p": round(was if was and was > cur else cur, 2),
                           "t": " ".join(c.get("name", "") for c in (var.get("categories") or [])[:1])}
                    if was and was > cur + 0.004:
                        row["s"] = round(cur, 2)
                    if img:
                        row["img"] = img
                    out.append(row)
                    break  # една опаковка на вариант (най-малката е първа)
    print(f"  metro     {len(out):6} артикула ({len(ids)} в търсенето)")
    return out


# ---------------------------------------------------------------- main


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=HERE.parent / "data" / "v1")
    ap.add_argument("--only", nargs="*", choices=["bulmag", "avanti", "metro", "ebag"])
    ap.add_argument("--ebag-budget", type=int, default=int(os.environ.get("EBAG_BUDGET", "4000")))
    args = ap.parse_args()
    out: Path = args.out

    load = lambda f, d: json.loads((out / f).read_text(encoding="utf-8")) if (out / f).exists() else d  # noqa: E731
    catalog: list[dict] = load("catalog.json", [])
    # Добавеното от предишно пускане — остава за източник, който днес не е пуснат или е дал грешка.
    # В GitHub КЗП вече е презаписал catalog.json — предишните са свалени от сайта като *-prev.json.
    prev_catalog = load("catalog-prev.json", None) or catalog
    old_prices = {(x["c"], x["k"]): x for x in (load("shops-prev.json", None) or load("prices/shops.json", []))}
    previous: dict[str, list[dict]] = {}
    for x in prev_catalog:
        if "t" in x:
            pr = old_prices.get((x["c"], x["k"]), {})
            previous.setdefault(x["c"], []).append({**x, **({"s": pr["s"]} if pr.get("s") else {})})
    catalog = [p for p in catalog if "t" not in p]  # само КЗП
    kzp = {(p["c"], p["k"]) for p in catalog}
    ebag_state: dict = load("shops-ebag.json", {})
    images: dict = load("images-own.json", None) or load("images.json", {})
    meta: dict = load("meta.json", {})

    rows: list[dict] = []
    for name, fn in (("bulmag", bulmag), ("avanti", avanti), ("metro", metro), ("ebag", lambda: ebag(ebag_state, args.ebag_budget))):
        got: list[dict] = []
        if not args.only or name in args.only:
            try:
                got = fn()
            except Exception as e:  # един източник да не спира останалите
                print(f"  {name:<9} ГРЕШКА {e}", file=sys.stderr)
        if not got and previous.get(name):
            got = previous[name]
            print(f"  {name:<9} ползвам предишните {len(got)} артикула")
        rows += got

    seen = set(kzp)
    added: list[dict] = []
    prices: list[dict] = []
    new_img = 0
    per_chain: dict[str, int] = {}
    for r in rows:
        key = (r["c"], r["k"])
        ik = f"{r['c']}|{r['k']}"
        if r.get("img") and ik not in images:
            images[ik] = r["img"]
            new_img += 1
        if key in seen:
            continue
        seen.add(key)
        # Само последното ниво на категорията („Био > Био снакс > Био солети“ -> „Био солети“): по-малък файл.
        cat = re.split(r"\s*[>/]\s*", r.get("t") or "")[-1].strip()
        added.append({"c": r["c"], "k": r["k"], "n": r["n"], "g": 0, "p": r["p"], "t": cat})
        pr = {"c": r["c"], "k": r["k"], "p": r["p"], "nt": 1}
        if r.get("s"):
            pr["s"], pr["ns"] = r["s"], 1
        prices.append(pr)
        per_chain[r["c"]] = per_chain.get(r["c"], 0) + 1

    catalog += added
    catalog.sort(key=lambda p: (p["c"], p["n"]))

    def dump(name: str, obj) -> None:
        (out / name).parent.mkdir(parents=True, exist_ok=True)
        (out / name).write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    for f in ("catalog-prev.json", "shops-prev.json"):
        (out / f).unlink(missing_ok=True)
    dump("catalog.json", catalog)
    dump("prices/shops.json", sorted(prices, key=lambda x: (x["c"], x["k"])))
    dump("images-own.json", images)
    dump("shops-ebag.json", ebag_state)
    for c, n in per_chain.items():
        meta.setdefault("chains", {}).setdefault(c, {})["shop"] = n
    if meta:
        dump("meta.json", meta)
    print(f"Онлайн каталози: +{len(added)} артикула ({', '.join(f'{c} {n}' for c, n in per_chain.items())}), "
          f"+{new_img} снимки; общо {len(catalog)} в каталога")


if __name__ == "__main__":
    main()
