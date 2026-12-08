"""Сваля страниците на брошурите, които нямат структурирани данни, за да ги прочете AI (Claude).

    python ingest/brochure_pages.py            # Billa
    python ingest/brochure_pages.py --check    # само казва дали има нова брошура
    python ingest/brochure_pages.py --all      # всичко непрочетено: брошурите и каталозите на BILLA, листовките на Lidl
                                               # (всяка се записва в своя файл: ai/<верига>-<id>.json)

Страниците отиват в ingest/cache/pages/<верига>/<идентификатор>/pNN.jpg.
След това Claude Code ги чете по правилата в ingest/ai/README.md, а ai_build.py ги проверява и сглобява.
`brochures.py` взима офертите от там.

Fantastico (FlippingBook) още не се сваля автоматично: страниците му са зад подписани адреси.
"""
from __future__ import annotations

import argparse
import html
import json
import re
import sys
import time
import urllib.request
from datetime import date
from pathlib import Path

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36"
HERE = Path(__file__).resolve().parent


def get(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "bg-BG,bg;q=0.9"})
    with urllib.request.urlopen(req, timeout=90) as r:
        return r.read()


def save_info(folder: Path, info: dict) -> None:
    """За ai_build.py: от коя брошура са страниците."""
    (folder / "info.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")


SITE = "https://www.billa.bg"


def read_ids(chain: str) -> set[str]:
    """Вече прочетените брошури: ai/billa.json (седмичната) и ai/billa-*.json (каталозите)."""
    return {json.loads(f.read_text(encoding="utf-8")).get("id") for f in (HERE / "ai").glob(f"{chain}*.json")}


def billa_list(everything: bool) -> list[tuple[str, str, str | None, str | None]]:
    """(страница, име, от, до). Освен седмичната брошура BILLA публикува предстояща и няколко каталога."""
    week = ("/promocii/sedmichna-broshura", "Седмична брошура", None, None)
    if not everything:
        return [week]
    page = get(SITE + "/promocii").decode("utf-8", "replace")
    today = date.today()
    out = []
    for m in re.finditer(r'<a [^>]*href="(/[^"]+)"[^>]*data-teaser-name="([^"]*)"[^>]*>(.*?)</a>', page, re.S):
        d = re.search(r"Валидност:\s*(\d\d)\.(\d\d)\.?\s*[-–]\s*(\d\d)\.(\d\d)", re.sub(r"<[^>]+>", " ", m[3]))
        if not d:
            continue
        to = date(today.year, int(d[4]), int(d[3]))
        if (today - to).days > 180:  # „06.01“, гледано през декември, е догодина
            to = to.replace(year=today.year + 1)
        frm = date(to.year, int(d[2]), int(d[1]))
        if frm > to:
            frm = frm.replace(year=to.year - 1)
        out.append((m[1], html.unescape(m[2]), frm.isoformat(), to.isoformat()))
    if not out:
        raise RuntimeError("не намирам брошурите на billa.bg/promocii")
    return out


def billa(check: bool = False, everything: bool = False) -> dict:
    out, known = [], read_ids("billa")
    for path, title, frm, to in billa_list(everything):
        page = get(SITE + path).decode("utf-8", "replace")
        pubs = sorted(set(re.findall(r'data-publication="(https://view\.publitas\.com/[^"]+)"', page)))
        if not pubs:
            raise RuntimeError(f"не намирам брошура на billa.bg{path}")
        for pub in pubs:
            pub = pub.rstrip("/")
            slug = pub.rsplit("/", 1)[-1]
            # „..._03-12-09-12-2026__cw49_web“ -> 2026-12-03 .. 2026-12-09
            m = re.search(r"(\d\d)-(\d\d)-(\d\d)-(\d\d)-(\d{4})", slug)
            if m and not frm:
                frm, to = f"{m[5]}-{m[2]}-{m[1]}", f"{m[5]}-{m[4]}-{m[3]}"
            folder = HERE / "cache" / "pages" / "billa" / slug
            info = {"chain": "billa", "id": slug, "title": title, "url": pub + "/", "from": frm, "to": to,
                    "folder": str(folder), "already_read": slug in known}
            if not check and not (everything and info["already_read"]):
                spreads = json.loads(get(pub + "/spreads.json"))
                folder.mkdir(parents=True, exist_ok=True)
                n = 0
                for sp in spreads:
                    for p in sp["pages"]:
                        f = folder / f"p{p['number']:02d}.jpg"
                        if not f.exists() or f.stat().st_size == 0:
                            f.write_bytes(get("https://view.publitas.com" + p["images"]["at1200"]))
                            time.sleep(0.3)
                        n += 1
                info["pages"] = n
                save_info(folder, info)
            out.append(info)
    return {"billa": out}


LIDL_LIST = "https://www.lidl.bg/c/broshura/s10020060"
LIDL_FLYER = "https://endpoints.leaflets.schwarz/v4/flyer?flyer_identifier={}&region_id=0&region_code=0"


def lidl(check: bool = False) -> dict:
    """Листовките от lidl.bg. Сайтът дава структурирано само ~50 оферти; останалите са в страниците.

    До страниците се записва pages.json: номер и описание на всяка („alt“), за да се прескочат
    дрехите и инструментите, без да се отварят.
    """
    page = get(LIDL_LIST).decode("utf-8", "replace")
    slugs = list(dict.fromkeys(re.findall(r'href="[^"]*/l/bg/broshura/([^/"]+)/', page)))
    if not slugs:
        raise RuntimeError("не намирам листовките на lidl.bg/c/broshura")
    out, known, today = [], read_ids("lidl"), date.today().isoformat()
    for slug in slugs:
        fl = json.loads(get(LIDL_FLYER.format(slug)))["flyer"]
        frm, to = fl["offerStartDate"], fl["offerEndDate"]
        if to < today:
            continue
        # „koshnica“ и „traino“ са постоянни адреси с ново съдържание, затова срокът е част от името.
        ident = f"{slug.strip('-')}_{frm}_{to}"
        folder = HERE / "cache" / "pages" / "lidl" / ident
        pages = [p for p in fl["pages"] if p.get("zoom") or p.get("image")]
        info = {"chain": "lidl", "id": ident, "title": f"{fl['title']} — {fl['name']}",
                "url": f"https://www.lidl.bg/l/bg/broshura/{slug}/ar/0", "from": frm, "to": to,
                "folder": str(folder), "already_read": ident in known, "pages": len(pages),
                # Листовка за рецепти и състав няма цени.
                "priced_pages": sum("€" in (p.get("keyWords") or "") for p in pages)}
        if not check and not info["already_read"] and info["priced_pages"]:
            folder.mkdir(parents=True, exist_ok=True)
            for p in pages:
                f = folder / f"p{p['number']:02d}.jpg"
                if not f.exists() or f.stat().st_size == 0:
                    f.write_bytes(get(p.get("zoom") or p["image"]))
                    time.sleep(0.3)
            (folder / "pages.json").write_text(json.dumps(
                [{"page": p["number"], "alt": p.get("altText") or ""} for p in pages],
                ensure_ascii=False, indent=1), encoding="utf-8")
            save_info(folder, info)
        out.append(info)
    return {"lidl": out}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="само провери, без да сваляш")
    ap.add_argument("--all", action="store_true", help="и предстоящата брошура и каталозите на BILLA, и листовките на Lidl")
    args = ap.parse_args()
    found = billa(args.check, args.all)
    if args.all:
        found |= lidl(args.check)
    print(json.dumps(found, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    main()
