"""Чете седмичните брошури на веригите: текущата и, когато вече е публикувана, следващата седмица.

Изход: ../data/v1/brochures.json
  {
    "generated": "...",
    "chains": {"kaufland": {"offers": N, "weeks": [["2026-11-30","2026-12-06"], ...]}, ...},
    "offers": [
      {"c": "kaufland", "k": "09700011", "t": "Банани", "u": "кг",
       "p": 1.35,            # цена за всички (null, ако офертата е само с карта)
       "op": 1.89,           # обичайна цена (ако е известна)
       "d": 28,              # отстъпка в % за всички
       "card": "kaufland_card" | "lidl_plus" | null,
       "cp": 1.15,           # цена с карта (ако е известна)
       "cd": 39,             # отстъпка с карта в % (ако е известна)
       "from": "2026-11-30", "to": "2026-12-06",
       "cat": "Плодове и зеленчуци", "img": "https://..."}
    ]
  }

„k“ е кодът на продукта във веригата. За Kaufland (klNr) и Lidl (nat) той е същият като в
kolkostruva.bg, така че офертата се връзва директно с каталога.

Поддържани: Kaufland, Lidl (структурирани данни в сайта); Billa — прочетена с AI от страниците
(brochure_pages.py сваля страниците, Claude ги чете в ingest/ai/billa.json; кодът се търси в каталога
на kolkostruva и, ако няма сигурно съвпадение, е „ai-…“).
Още не: Fantastico (FlippingBook зад подписани адреси), Metro (сайтът блокира автоматичен достъп).
"""
from __future__ import annotations

import argparse
import html as htmllib
import json
import re
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36"


def get(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "bg-BG,bg;q=0.9"})
    with urllib.request.urlopen(req, timeout=90) as r:
        return r.read().decode("utf-8", "replace")


def r2(x):
    return round(float(x), 2) if isinstance(x, (int, float)) else None


def money(s: str | None):
    """„1,89 €“ -> 1.89"""
    if not s:
        return None
    m = re.search(r"(\d+(?:[.,]\d+)?)", s.replace("\xa0", " "))
    return float(m.group(1).replace(",", ".")) if m else None


# ---------------------------------------------------------------- Kaufland
KAUFLAND_URL = "https://www.kaufland.bg/aktualni-predlozheniya/oferti.html"
KAUFLAND_SKIP = re.compile(r"Текстил|Игри|играчки|Ел\. уреди|Цветя|Нехранителни", re.I)


def kaufland() -> list[dict]:
    page = get(KAUFLAND_URL)
    i = page.find('"offerData":')
    if i < 0:
        raise RuntimeError("Kaufland: не намерих offerData в страницата (сайтът е сменен?)")
    data, _ = json.JSONDecoder().raw_decode(page, i + len('"offerData":'))
    out = []
    for cycle in data.get("cycles", []):
        for cat in cycle.get("categories", []):
            cname = re.sub(r"\s+\d\d\.\d\d\.\d{4}.*$", "", cat.get("displayName", "")).strip()
            if KAUFLAND_SKIP.search(cname):
                continue
            for o in cat.get("offers", []):
                price = r2(o.get("price"))
                old = money(o.get("formattedOldPrice"))
                ld = int(o.get("loyaltyDiscount") or 0)
                title = " ".join(x for x in [o.get("title", ""), (o.get("subtitle") or "").replace("\n", " ")] if x).strip()
                card_price = None
                if ld:
                    # Отстъпката с карта е спрямо обичайната цена.
                    base = old or (price if not o.get("discount") else None)
                    card_price = round(base * (1 - ld / 100), 2) if base else None
                if price is None and not ld:
                    continue  # без цена и без отстъпка с карта: само реклама
                out.append({
                    "c": "kaufland", "k": o.get("klNr") or o.get("offerId"), "t": title,
                    "u": o.get("unit") or "", "p": price, "op": old,
                    "d": int(o.get("discount") or 0) or None,
                    "card": "kaufland_card" if ld else None, "cp": card_price, "cd": ld or None,
                    "from": o.get("dateFrom"), "to": o.get("dateTo"), "cat": cname,
                    "img": o.get("listImage"),
                })
    return out


# ---------------------------------------------------------------- Lidl
LIDL_BASE = "https://www.lidl.bg"


def lidl_items(page: str) -> list[dict]:
    return [json.loads(htmllib.unescape(m.group(1))) for m in re.finditer(r'data-grid-data="([^"]+)"', page)]


def lidl_keep(it: dict) -> bool:
    kf = it.get("keyfacts") or {}
    if kf.get("analyticsCategory") == "Food":
        return True
    cat = kf.get("wonCategoryPrimary") or ""
    return bool(re.search(r"Дрогерия|Почист|Хигиен|Перилни|Козмет", cat))


def iso(ts):
    return datetime.fromtimestamp(ts, timezone.utc).astimezone().strftime("%Y-%m-%d") if ts else None


def lidl(delay: float = 0.7) -> list[dict]:
    home = get(LIDL_BASE + "/")
    pages = sorted(set(re.findall(r'href="(?:https://www\.lidl\.bg)?(/c/[a-z0-9\-]+/a\d+)"', home)))
    items = {it["erpNumber"]: it for it in lidl_items(home) if it.get("erpNumber")}
    for p in pages:
        time.sleep(delay)
        try:
            for it in lidl_items(get(LIDL_BASE + p)):
                if it.get("erpNumber"):
                    items[it["erpNumber"]] = it
        except Exception as e:  # една счупена страница не трябва да спира останалите
            print(f"  Lidl {p}: {e}", file=sys.stderr)

    out = []
    for it in items.values():
        if not lidl_keep(it):
            continue
        rp = (it.get("regionsPrices") or {}).get("1") or {}
        cur = rp.get("currentPrice") or {}
        lp = ((rp.get("currentLidlPlusPrice") or {}).get("price")) or {}
        price, card_price = r2(cur.get("price")), r2(lp.get("price"))
        disc = (cur.get("discount") or {})
        old = r2(cur.get("oldPrice") or disc.get("deletedPrice")) or r2((lp.get("discount") or {}).get("deletedPrice"))
        if price is None and card_price is None:
            continue
        if price is not None and old is None and card_price is None:
            continue  # обикновена цена, не е промоция
        brand = ((it.get("brand") or {}).get("name") or "").strip(" -")
        title = it.get("title") or ""
        if brand and brand.lower() not in title.lower():
            title = f"{brand} {title}"
        pack = ((cur.get("packaging") or lp.get("packaging") or {}).get("text") or "")
        cd = None
        if card_price and old:
            cd = round(100 * (1 - card_price / old))
        out.append({
            "c": "lidl", "k": str(it.get("nat") or it["erpNumber"]), "t": title.strip(), "u": pack,
            "p": price, "op": old, "d": disc.get("percentageDiscount") if price is not None else None,
            "card": "lidl_plus" if card_price else None, "cp": card_price, "cd": cd,
            "from": iso(it.get("storeStartDate")), "to": iso(it.get("storeEndDate")),
            "cat": ((it.get("keyfacts") or {}).get("wonCategoryPrimary") or "").split("/")[-1],
            "img": ((it.get("imageList_V2") or [{}])[0].get("variants") or [{}])[0].get("sizes", {}).get("smallUrl"),
        })
    return out


# ---------------------------------------------------------------- прочетени с AI
# Billa и Fantastico нямат структурирани данни. Claude Code чете страниците им (brochure_pages.py)
# и записва ingest/ai/<верига>.json:
#   {"chain": "billa", "id": "...", "from": "2026-12-03", "to": "2026-12-09", "read_at": "...",
#    "items": [{"brand": "ВЕРЕЯ", "name": "Кисело мляко 4,5%", "size": "400 г", "price": 0.69,
#               "old": 0.95, "discount": 27, "card": false, "per": false, "note": "",
#               "from": "2026-12-03", "to": "2026-12-09", "page": 2}]}
# „card_price“ (по избор): цената с карта, когато „price“ важи за всички. Правилата за четене: ai/README.md.
AI_DIR = Path(__file__).resolve().parent / "ai"
AI_CARDS = {"billa": "billa_card", "fantastico": "fantastico_card", "lidl": "lidl_plus"}

_LAT = dict(zip("абвгдежзийклмнопрстуфхцчшщъьюя",
                ["a", "b", "v", "g", "d", "e", "j", "z", "i", "i", "k", "l", "m", "n", "o", "p", "r", "s", "t",
                 "u", "f", "h", "z", "ch", "sh", "sht", "a", "", "iu", "ia"]))


def _phon(s: str) -> str:
    """Една и съща дума на кирилица и латиница дава един ключ („Лакрима“ = „Lacrima“)."""
    s = "".join(_LAT.get(ch, ch) for ch in s.lower())
    for a, b in (("ph", "f"), ("ck", "k"), ("qu", "kv"), ("w", "v"), ("x", "ks"), ("y", "i"), ("ts", "z")):
        s = s.replace(a, b)
    s = re.sub(r"c(?=[eiy])", "s", s).replace("c", "k").replace("q", "k")
    return re.sub(r"(.)\1+", r"\1", s)


_SIZE = re.compile(r"(\d+(?:[.,]\d+)?)\s*(кг|kg|гр?|g|мл|ml|л|l)(?![a-zа-я])", re.I)


def _size(s: str):
    """„400 г“, „320ГР“, „1Л“ -> (400.0, 'g'); без единица -> None"""
    m = _SIZE.search(s)
    if not m:
        return None
    v, u = float(m[1].replace(",", ".")), m[2].lower()
    if u in ("кг", "kg"):
        return v * 1000, "g"
    if u in ("л", "l"):
        return v * 1000, "ml"
    return v, "ml" if u in ("мл", "ml") else "g"


_STOP = {"различни", "видове", "вида", "от", "за", "с", "със", "и", "в", "на", "бр", "billa", "била"}


def _words(s: str) -> list[str]:
    s = _SIZE.sub(" ", s.lower())
    return [_phon(w) for w in re.findall(r"[a-zа-я]{2,}", s) if w not in _STOP]


def _nums(s: str) -> set[str]:
    """Числата, които различават варианти: „4,5%“, „101 - 110“ (без грамажа)."""
    s = _SIZE.sub(" ", s)
    return {n.replace(",", ".") for n in re.findall(r"\d+(?:[.,]\d+)?", s)}


def _match(it: dict, cands: list[tuple[dict, list[str], tuple | None, set[str]]], by_price: bool = False) -> dict | None:
    """Продуктът от каталога, ако съвпадението е сигурно: всички думи и числа от брошурата
    присъстват в името му и грамажът е същият. Иначе None (офертата остава самостоятелна).

    by_price: Lidl подава в КЗП имена без грамаж. Тогава размерът се потвърждава от цената
    (обичайната в листовката е тази в каталога), иначе 450 мл би минало за 1,35 л."""
    text = f"{it.get('brand', '')} {it.get('name', '')}"
    want, nums = _words(text), _nums(text)
    size_txt = it.get("size") or ""
    if len(want) < 2 or re.search(r"\d\s*[xх×]\s*\d|[xх×]\s*\d", size_txt, re.I):
        return None  # мултипакетите („2 x 400 г“) не са същото като една опаковка
    size = _size(size_txt)
    best, best_cov = None, 0.0
    for prod, words, psize, pnums in cands:
        hit = lambda w: any(x[:5] == w[:5] if len(w) >= 5 else x == w for x in words)
        if not all(hit(w) for w in want) or not nums <= pnums:
            continue
        if size and psize and abs(size[0] - psize[0]) > 0.02 * size[0]:
            continue
        if by_price and not (size and psize):
            known = [x for x in (it.get("old"), it.get("price"), it.get("card_price")) if x]
            if not any(abs(prod["p"] - x) < 0.015 for x in known):
                continue
        cov = sum(any(x[:5] == w[:5] for w in want) for x in words) / max(1, len(words))
        if cov > best_cov:
            best, best_cov = prod, cov
    return best


def ai_offers(cid: str) -> list[dict]:
    files = sorted(AI_DIR.glob(f"{cid}.json")) + sorted(AI_DIR.glob(f"{cid}-*.json"))
    if not files:
        raise FileNotFoundError(f"{cid}.json още не е прочетен")
    docs = {}  # една и съща брошура може да е прочетена като „предстояща“ и после като седмична
    for f in files:
        doc = json.loads(f.read_text(encoding="utf-8"))
        docs.setdefault(doc["id"], doc)
    items = [{**it, "from": it.get("from") or d.get("from"), "to": it.get("to") or d.get("to")}
             for d in docs.values() for it in d.get("items", [])]
    catalog = HERE_DATA / "catalog.json"
    cands = []
    if catalog.exists():
        for p in json.loads(catalog.read_text(encoding="utf-8")):
            if p["c"] == cid:
                cands.append((p, _words(p["n"]), _size(p["n"]), _nums(p["n"])))
    out, matched = [], 0
    for it in items:
        price = r2(it.get("price"))
        if price is None or not it.get("name"):
            continue
        # Грамажът отива в „u“; приложението го показва след заглавието.
        title = " ".join(x for x in (it.get("brand", "").strip(), it["name"].strip()) if x)
        prod = _match(it, cands, by_price=cid == "lidl")
        matched += prod is not None
        k = prod["k"] if prod else "ai-" + re.sub(r"[^a-z0-9]+", "-", _phon(f"{title} {it.get('size', '')}")).strip("-")[:60]
        # Обикновената цена (малката опаковка до офертата) е потвърдена цена, но не и промоция.
        reg = bool(it.get("regular"))
        op = price if reg else r2(it.get("old"))
        both = r2(it.get("card_price"))  # има и цена за всички, и по-ниска с карта
        card = bool(it.get("card")) and both is None
        pct = lambda x: it.get("discount") if both is None and it.get("discount") else (round(100 * (1 - x / op)) if op and not reg else None)
        out.append({
            "c": cid, "k": k, "t": title, "u": "кг" if it.get("per") else (it.get("size") or ""),
            "p": None if card else price, "op": op,
            "d": None if card else pct(price),
            "card": AI_CARDS.get(cid) if card or both else None, "cp": price if card else both,
            "cd": pct(price) if card else pct(both) if both else None,
            "from": it["from"], "to": it["to"],
            "cat": "", "img": None, "note": it.get("note") or "", "ai": True,
            **({"reg": True} if reg else {}),
        })
    print(f"  {cid}: AI оферти {len(out)}, свързани с каталога {matched}, от {len(docs)} брошури")
    return _merge(out)


def _merge(offers: list[dict]) -> list[dict]:
    """Една оферта често е и в седмичната брошура, и в каталога: същата цена с припокриващ се срок е един ред."""
    out: list[dict] = []
    by: dict[tuple, list[dict]] = {}
    for o in sorted(offers, key=lambda o: o["from"]):
        same = by.setdefault((o["k"], o["t"], o["u"], o["p"], o["cp"], o["card"]), [])
        hit = next((x for x in same if o["from"] <= x["to"] and (x["op"] == o["op"] or None in (x["op"], o["op"]))), None)
        if hit:
            hit["to"] = max(hit["to"], o["to"])
            for f in ("op", "d", "cd"):
                hit[f] = o[f] if hit[f] is None else hit[f]
        else:
            same.append(o)
            out.append(o)
    return out


def lidl_all() -> list[dict]:
    """Офертите от сайта (точни) + листовките, прочетени с AI. Ако офертата е и на двете места, остава тази от сайта."""
    site = lidl()
    try:
        read = ai_offers("lidl")
    except FileNotFoundError:
        return site
    by: dict[tuple, list[dict]] = {}
    for s in site:
        by.setdefault((s["p"], s["cp"], s["op"]), []).append(s)
    codes = {s["k"]: s for s in site}

    def same(o: dict) -> dict | None:
        """Същият код, или същите цени, срок и поне една дума от името."""
        over = lambda s: (s["from"] or "") <= o["to"] and (s["to"] or "9999") >= o["from"]
        if o["k"] in codes and over(codes[o["k"]]):
            return codes[o["k"]]
        words = {w[:5] for w in _words(o["t"])}
        hits = [(len(words & {w[:5] for w in _words(s["t"])}), s) for s in by.get((o["p"], o["cp"], o["op"]), []) if over(s)]
        n, best = max(hits, key=lambda h: h[0], default=(0, None))
        return best if n else None

    pairs = [(o, same(o)) for o in read]
    new = [o for o, s in pairs if s is None]
    found = {s["k"] for _, s in pairs if s}
    print(f"  lidl: от сайта {len(site)} (и в листовките: {len(found)}), от листовките още {len(new)}")
    return site + new


HERE_DATA = Path(__file__).resolve().parent.parent / "data" / "v1"

READERS = {
    "kaufland": kaufland, "lidl": lidl_all,
    "billa": lambda: ai_offers("billa"), "fantastico": lambda: ai_offers("fantastico"),
}


LAST_KEEP_DAYS = 400


def named(o: dict) -> bool:
    """Магазинът понякога пуска оферта без име (Kaufland, 08.12.2026). Такава не може да се покаже."""
    return bool((o.get("t") or "").strip())


def update_last(path: Path, offers: list[dict], today: str) -> None:
    """Архив „последна известна цена“: всеки продукт, който някога е бил в брошура, остава в базата.

    Когато офертата изтече, магазинът не е длъжен да казва цената (КЗП обхваща само основните
    храни). Тогава знаем само последната промоционална цена и обичайната, ако търговецът я е
    посочил в брошурата. Приложението ги показва в жълто като непотвърдени.

      last.json: {"generated": "...", "items": [
        {"c", "k", "t", "u", "cat",           # снимката е в images.json
         "p", "card", "cp",       # последната промоционална цена (за всички / с карта)
         "from", "to",            # кога важеше тази оферта
         "op", "opTo",            # последната обявена обичайна цена и до кога важеше офертата, в която е казана
         "seen"}]}                # последният ден, в който продуктът е бил в брошура
    """
    items: dict[str, dict] = {}
    if path.exists():
        try:
            for it in json.loads(path.read_text(encoding="utf-8")).get("items", []):
                if it.get("t"):  # запис без име събаря приложението (и вече инсталираните версии)
                    items[f"{it['c']}|{it['k']}"] = it
        except Exception as e:
            print(f"  last.json: не се чете ({e}); започвам наново", file=sys.stderr)
    before = len(items)
    # Офертата с най-късен край печели (следващата седмица е по-нова от текущата).
    for o in sorted(offers, key=lambda o: (o.get("to") or "", o.get("from") or "")):
        if not o.get("k") or not named(o) or (o.get("p") is None and o.get("cp") is None):
            continue
        key = f"{o['c']}|{o['k']}"
        prev = items.get(key, {})
        it = {
            "c": o["c"], "k": o["k"], "t": o["t"], "u": o.get("u") or "", "cat": o.get("cat") or prev.get("cat") or "",
            "p": o.get("p"), "card": o.get("card"), "cp": o.get("cp"),
            "from": o.get("from"), "to": o.get("to"),
            "op": prev.get("op"), "opTo": prev.get("opTo"), "seen": today,
        }
        if o.get("op") is not None:
            it["op"], it["opTo"] = o["op"], o.get("to")
        items[key] = {k: v for k, v in it.items() if v not in (None, "")}
    cutoff = (datetime.now() - timedelta(days=LAST_KEEP_DAYS)).strftime("%Y-%m-%d")
    out = [it for it in items.values() if (it.get("to") or it.get("seen") or "") >= cutoff]
    out.sort(key=lambda it: (it["c"], it["k"]))
    path.write_text(json.dumps({
        "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "items": out,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    expired = sum(1 for it in out if (it.get("to") or "") < today)
    print(f"Последни цени: {len(out)} продукта (+{len(out) - before}), от тях с изтекла оферта {expired} -> {path}")


def main():
    here = Path(__file__).resolve().parent
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=here.parent / "data" / "v1" / "brochures.json")
    ap.add_argument("--only", nargs="*", choices=list(READERS))
    args = ap.parse_args()

    prev = {}
    if args.out.exists():
        prev = json.loads(args.out.read_text(encoding="utf-8"))
    today = datetime.now().strftime("%Y-%m-%d")
    offers, chains = [], {}
    for cid, fn in READERS.items():
        if args.only and cid not in args.only:
            # Веригите, които не четем сега, остават с предишните си оферти.
            got = [o for o in prev.get("offers", []) if o["c"] == cid and (o.get("to") or "") >= today and named(o)]
            if got:
                chains[cid] = prev.get("chains", {}).get(cid, {"offers": len(got)})
                offers += got
            continue
        try:
            got = fn()
        except Exception as e:
            # Ако веригата временно не отговаря, пазим предишните ѝ оферти, които още важат.
            print(f"  {cid}: ГРЕШКА {e}; ползвам предишните данни", file=sys.stderr)
            got = [o for o in prev.get("offers", []) if o["c"] == cid and (o.get("to") or "") >= today]
        got = [o for o in got if (o.get("to") or "9999") >= today]
        nameless = sum(1 for o in got if not named(o))
        if nameless:
            print(f"  {cid}: пропуснати оферти без име: {nameless}", file=sys.stderr)
            got = [o for o in got if named(o)]
        weeks = sorted({(o["from"], o["to"]) for o in got if o.get("from") and o.get("to")})
        chains[cid] = {"offers": len(got), "card": sum(1 for o in got if o["card"]), "weeks": weeks[:8]}
        print(f"  {cid:<9} оферти={len(got):5}  с карта={chains[cid]['card']:4}  седмици={sorted({w[0] for w in weeks})}")
        offers += got

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps({
        "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "chains": chains, "offers": offers,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Готово: {len(offers)} оферти -> {args.out} ({args.out.stat().st_size/1024:.0f} KB)")

    # И вчерашните оферти: изтеклата вчера също трябва да остане в архива.
    update_last(args.out.parent / "last.json", prev.get("offers", []) + offers, today)

    # Архив със снимки: всеки продукт, който някога е бил в брошура, пази снимката си. Расте всяка седмица.
    # Собствените снимки са в images-own.json; images.py после прави images.json (+ снимки от друга верига).
    img_path = args.out.parent / "images-own.json"
    old_path = args.out.parent / "images.json"
    src = img_path if img_path.exists() else old_path
    images = json.loads(src.read_text(encoding="utf-8")) if src.exists() else {}
    before = len(images)
    for o in offers:
        if o.get("img") and o.get("k"):
            images[f"{o['c']}|{o['k']}"] = o["img"]
    img_path.write_text(json.dumps(images, ensure_ascii=False, separators=(",", ":"), sort_keys=True), encoding="utf-8")
    if not old_path.exists() or src == old_path:
        old_path.write_text(img_path.read_text(encoding="utf-8"), encoding="utf-8")  # докато images.py не е минал
    print(f"Снимки: {len(images)} (+{len(images) - before}) -> {img_path}")


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    main()
