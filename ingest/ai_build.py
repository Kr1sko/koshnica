"""Проверява прочетеното от брошура и го сглобява във файл за brochures.py.

    python -I -X utf8 ingest/ai_build.py ingest/cache/pages/lidl/<id>

Чете info.json и read-*.json от папката (правилата са в ai/README.md) и записва ai/<верига>-<id>.json.
При грешка не записва нищо: оправи read-*.json, като погледнеш страницата пак.
"""
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
DAY = re.compile(r"\d{4}-\d\d-\d\d")


def problems(it: dict, info: dict) -> list[str]:
    out = []
    num = lambda f: isinstance(it.get(f), (int, float)) and not isinstance(it.get(f), bool)
    if not (it.get("name") or "").strip():
        out.append("няма име")
    if not num("price") or not 0 < it["price"] < 500:
        return out + [f"цена {it.get('price')!r}"]
    if it.get("old") is not None and (not num("old") or it["old"] <= it["price"]):
        out.append(f"старата цена {it['old']} не е по-висока от {it['price']}")
    cp = it.get("card_price")
    if cp is not None and (not num("card_price") or not 0 < cp < it["price"] or it.get("card")):
        out.append(f"цена с карта {cp} при {it['price']}, card={it.get('card')}")
    # Отпечатаният процент трябва да излиза от двете цени: така се хваща сбъркана цифра.
    for price, pct in ((it["price"], it.get("discount")), (cp, it.get("card_discount"))):
        if pct is None or not isinstance(price, (int, float)):
            continue
        if not 1 <= pct <= 90:
            out.append(f"процент {pct}")
        elif it.get("old") and abs(100 * (1 - price / it["old"]) - pct) > 1.6:
            out.append(f"{it['old']} -> {price} е {100 * (1 - price / it['old']):.0f}%, а пише {pct}%")
    frm, to = it.get("from") or info["from"], it.get("to") or info["to"]
    if not (DAY.fullmatch(frm) and DAY.fullmatch(to) and frm <= to):
        out.append(f"срок {frm} – {to}")
    elif to < info["from"] or frm > info["to"]:
        out.append(f"срок {frm} – {to} извън брошурата {info['from']} – {info['to']}")
    return out


def main() -> int:
    folder = Path(sys.argv[1])
    info = json.loads((folder / "info.json").read_text(encoding="utf-8"))
    items, seen, bad, twice = [], set(), 0, 0
    for f in sorted(folder.glob("read-*.json")):
        for it in json.loads(f.read_text(encoding="utf-8")):
            for p in problems(it, info):
                bad += 1
                print(f"  ! стр. {it.get('page')} {it.get('brand')} {it.get('name')}: {p}")
            key = tuple(str(it.get(x) or "").strip().lower() for x in ("brand", "name", "size", "price", "card_price", "from", "to"))
            if key in seen:
                twice += 1
                continue
            seen.add(key)
            items.append({**it, "from": it.get("from") or info["from"], "to": it.get("to") or info["to"]})
    items.sort(key=lambda it: it["page"])
    pages = sorted({it["page"] for it in items})
    print(f"{info['title']}: {len(items)} оферти от {len(pages)} страници {pages}, повторени {twice}, грешки {bad}")
    if bad or not items:
        print("Не е записано.")
        return 1
    out = HERE / "ai" / f"{info['chain']}-{info['id']}.json"
    out.write_text(json.dumps({
        **{k: info[k] for k in ("chain", "id", "title", "url", "from", "to")},
        "read_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "read_by": "Claude Code (абонамент)",
        "items": items,
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"-> {out}")
    return 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
