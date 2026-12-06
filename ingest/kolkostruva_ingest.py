"""Сваля дневните отворени данни от kolkostruva.bg (КЗП) и ги свива до малки
JSON файлове, които мобилното приложение чете.

Изход (в --out, по подразбиране ../data/v1):
  meta.json            дата на данните за всяка верига, брой обекти/продукти/промоции
  cities.json          населени места (ЕКАТТЕ код -> име), в които има обект на следените вериги
  catalog.json         всички продукти на следените вериги (за търсене в кошницата)
  prices/<ЕКАТТЕ>.json цените в даден град: обичайна (медиана по обектите) и промоционална, ако има
                       [{"c","k","p","s"?,"ns"?,"nt"}] — нужни са, за да се сметне кошницата по магазини
  prices/online.json   същото за онлайн веригите (eBag), важи за всички градове

Само стандартната библиотека на Python. Пускане:
  python kolkostruva_ingest.py            # последния наличен ден
  python kolkostruva_ingest.py --max-back 4
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import re
import statistics
import sys
import urllib.request
import zipfile
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

BASE = "https://kolkostruva.bg"
UA = "Mozilla/5.0 (kosnica-ingest)"

# Веригите се разпознават по ЕИК (последната част от името на CSV файла) — той не се мени,
# за разлика от търговското име. Фантастико подава от две юридически лица.
CHAINS: dict[str, dict] = {
    "lidl":       {"name": "Lidl",       "eik": ["131071587"]},
    "kaufland":   {"name": "Kaufland",   "eik": ["131129282"]},
    "billa":      {"name": "Billa",      "eik": ["130007884"]},
    "fantastico": {"name": "Fantastico", "eik": ["206255903", "831556063"]},
    "metro":      {"name": "Metro",      "eik": ["121644736"]},
    "ebag":       {"name": "eBag",       "eik": ["204786976"], "online": True},
    # По-малки и регионални вериги (същите, които сравнява и Пазарко).
    "tmarket":    {"name": "T-Market",   "eik": ["131324923"]},
    "bulmag":     {"name": "BulMag",     "eik": ["127585839"]},
    "avanti":     {"name": "Аванти",     "eik": ["105568755"]},
    "dar":        {"name": "Дар",        "eik": ["121127450"]},
    "sibies":     {"name": "СиБиЕс",     "eik": ["123587860"]},
    "leksi":      {"name": "Лекси",      "eik": ["200978413"]},
    "janet":      {"name": "Жанет",      "eik": ["102827804", "204096886"]},
    "bolero":     {"name": "Болеро",     "eik": ["102842770", "201628412"]},
    "cba":        {"name": "Коме CBA",   "eik": ["030466961"]},
    "zhizel":     {"name": "Жизел",      "eik": ["111017831"]},
}
EIK_TO_CHAIN = {eik: cid for cid, c in CHAINS.items() for eik in c["eik"]}

# Имена на градове, които в адресите на Lidl са съкратени или липсват.
CITY_OVERRIDES = {
    "68134": "София", "56784": "Пловдив", "10135": "Варна", "07079": "Бургас",
    "63427": "Русе", "68850": "Стара Загора", "56722": "Плевен", "10447": "Велико Търново",
    "16359": "Горна Оряховица", "14711": "Генерал Тошево", "17806": "Граф Игнатиево",
    "51809": "Нова Загора", "02659": "Банкя", "81178": "Черноморец",
}

COL_CITY, COL_STORE, COL_NAME, COL_CODE, COL_CAT, COL_PRICE, COL_PROMO = (
    "Населено място", "Търговски обект", "Наименование на продукта", "Код на продукта",
    "Категория", "Цена на дребно", "Цена в промоция",
)


def http_get(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def list_archives() -> list[str]:
    """Дати на наличните архиви, най-новите първи."""
    html = http_get(f"{BASE}/opendata").decode("utf-8", "replace")
    dates = sorted(set(re.findall(r"/opendata_files/(\d{4}-\d{2}-\d{2})\.zip", html)), reverse=True)
    if not dates:
        raise SystemExit("Не намерих архиви на kolkostruva.bg/opendata")
    return dates


def get_archive(date: str, cache: Path) -> zipfile.ZipFile:
    cache.mkdir(parents=True, exist_ok=True)
    path = cache / f"{date}.zip"
    if not path.exists():
        print(f"  свалям {date}.zip ...", flush=True)
        path.write_bytes(http_get(f"{BASE}/opendata_files/{date}.zip"))
    return zipfile.ZipFile(path)


def chain_of(filename: str) -> str | None:
    m = re.search(r"_(\d+)\.csv$", filename)
    return EIK_TO_CHAIN.get(m.group(1)) if m else None


def num(s: str) -> float:
    try:
        return float(s.strip().replace(",", "."))
    except (ValueError, AttributeError):
        return 0.0


def read_rows(zf: zipfile.ZipFile, name: str):
    with zf.open(name) as fh:
        text = io.TextIOWrapper(fh, encoding="utf-8-sig", newline="")
        yield from csv.DictReader(text)


def city_name_from_store(chain: str, store: str) -> str | None:
    # Lidl: "195 - София/ул. Княжевска 5"
    if chain == "lidl":
        m = re.match(r"\s*\d+\s*-\s*([^/]+)/", store)
        if m:
            return m.group(1).strip()
    # Kaufland: "Кауфланд София-Младост -  rp.София,ул. Филип Аврамов 3"
    if chain == "kaufland":
        m = re.search(r"\b(?:rp|гр)\.\s*([^,]+),", store)
        if m:
            return m.group(1).strip()
    # Billa: "Билла 225 Асеновград ул. ..." — взима само първата дума след номера
    if chain == "billa":
        m = re.match(r"\s*Билла\s+\d+\s+([А-Яа-я\-]+)", store)
        if m:
            return m.group(1).strip().title()
    # Общо: „гр. София, ...“, „гр.Стара Загора“, „ - Варна, ул.“
    m = re.search(r"(?<![а-яА-Я])гр\.\s*([А-Я][а-я]+(?:[ -][А-Яа-я]{3,}(?=[,\s]|$))?)", store)
    if m:
        return m.group(1).strip()
    # Коме CBA: обектът се казва като града („ДРАГОМАН“, „ИХТИМАН“)
    if chain == "cba" and re.fullmatch(r"[А-Я]+", store.strip()):
        return store.strip().title()
    return None


def main() -> None:
    ap = argparse.ArgumentParser()
    here = Path(__file__).resolve().parent
    ap.add_argument("--out", type=Path, default=here.parent / "data" / "v1")
    ap.add_argument("--cache", type=Path, default=here / "cache")
    ap.add_argument("--max-back", type=int, default=4,
                    help="колко архива назад да търси верига, която липсва в най-новия")
    args = ap.parse_args()

    dates = list_archives()[: args.max_back + 1]
    print(f"Налични архиви: {dates[0]} ... {dates[-1]}")

    # За всяка верига: файловете ѝ от най-новия архив, в който се среща.
    picked: dict[str, tuple[str, zipfile.ZipFile, list[str]]] = {}
    for date in dates:
        missing = [c for c in CHAINS if c not in picked]
        if not missing:
            break
        zf = get_archive(date, args.cache)
        by_chain = defaultdict(list)
        for n in zf.namelist():
            c = chain_of(n)
            if c in missing:
                by_chain[c].append(n)
        for c, files in by_chain.items():
            picked[c] = (date, zf, files)
    for c in CHAINS:
        if c not in picked:
            print(f"  ВНИМАНИЕ: {CHAINS[c]['name']} липсва в последните {len(dates)} архива")

    # (верига, код) -> продукт; (верига, код, град) -> цени по обекти
    products: dict[tuple[str, str], dict] = {}
    retail_all: dict[tuple[str, str], list[float]] = defaultdict(list)
    per_city: dict[tuple[str, str, str], dict] = {}
    city_names: dict[str, str] = {}
    city_stores: dict[str, set] = defaultdict(set)
    meta_chains = {}

    for cid, (date, zf, files) in picked.items():
        online = CHAINS[cid].get("online", False)
        stores, promo_keys = set(), set()
        for fname in files:
            for r in read_rows(zf, fname):
                code = (r.get(COL_CODE) or "").strip()
                name = " ".join((r.get(COL_NAME) or "").split())
                if not code or not name:
                    continue
                price, promo = num(r.get(COL_PRICE, "")), num(r.get(COL_PROMO, ""))
                if price <= 0:
                    continue
                city = "online" if online else (r.get(COL_CITY) or "").strip().zfill(5)
                store = (r.get(COL_STORE) or "").strip()
                stores.add(store)
                if not online:
                    city_stores[city].add((cid, store))
                    # Lidl е с най-чисти адреси, затова неговото име печели.
                    if city not in city_names or (cid == "lidl" and city_names[city][1] != "lidl"):
                        nm = city_name_from_store(cid, store)
                        if nm:
                            city_names[city] = (nm, cid)

                key = (cid, code)
                if key not in products:
                    products[key] = {"c": cid, "k": code, "n": name, "g": int(num(r.get(COL_CAT, "")))}
                retail_all[key].append(price)

                pc = per_city.setdefault((cid, code, city), {"retail": [], "promo": [], "stores": 0})
                pc["stores"] += 1
                pc["retail"].append(price)
                if 0 < promo < price:
                    pc["promo"].append(promo)
                    promo_keys.add(key)
        meta_chains[cid] = {
            "name": CHAINS[cid]["name"], "date": date, "online": online,
            "stores": len(stores), "products": len({k for k in products if k[0] == cid}),
            "promos": len(promo_keys),
        }
        print(f"  {CHAINS[cid]['name']:<11} {date}  обекти={len(stores):4}  продукти={meta_chains[cid]['products']:5}  в промоция={len(promo_keys):5}")

    out: Path = args.out
    for folder in ("promos", "prices"):
        (out / folder).mkdir(parents=True, exist_ok=True)
        for old in (out / folder).glob("*.json"):
            old.unlink()
    (out / "promos").rmdir()

    catalog = []
    for key, p in products.items():
        p = dict(p)
        p["p"] = round(statistics.median(retail_all[key]), 2)
        catalog.append(p)
    catalog.sort(key=lambda p: (p["c"], p["n"]))

    prices_by_city: dict[str, list] = defaultdict(list)
    n_promos = 0
    for (cid, code, city), pc in per_city.items():
        retail = round(statistics.median(pc["retail"]), 2)
        row = {"c": cid, "k": code, "p": retail, "nt": pc["stores"]}
        if pc["promo"]:
            row["s"] = round(min(pc["promo"]), 2)
            row["ns"] = len(pc["promo"])
            n_promos += 1
        prices_by_city[city].append(row)

    cities = []
    for code, st in city_stores.items():
        name = CITY_OVERRIDES.get(code) or (city_names[code][0] if code in city_names else None)
        if name:
            name = re.sub(r"^(гр|с)\.\s*", "", name)
        chains_here = sorted({c for c, _ in st})
        cities.append({"code": code, "name": name or f"ЕКАТТЕ {code}", "stores": len(st), "chains": chains_here})
    cities.sort(key=lambda c: (-c["stores"], c["name"]))

    def dump(path: Path, obj) -> None:
        path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    dump(out / "catalog.json", catalog)
    dump(out / "cities.json", cities)
    for city, items in prices_by_city.items():
        items.sort(key=lambda x: (x["c"], x["k"]))
        dump(out / "prices" / f"{city}.json", items)
    dump(out / "meta.json", {
        "source": "kolkostruva.bg (КЗП) — отворени данни",
        "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "currency": "EUR",
        "chains": meta_chains,
    })
    size = sum(f.stat().st_size for f in out.rglob("*.json"))
    print(f"Готово: {len(catalog)} продукта, {len(cities)} града, {n_promos} промоции, {size/1024:.0f} KB -> {out}")


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    main()
