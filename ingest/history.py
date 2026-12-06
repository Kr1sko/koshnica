"""Цените назад във времето: обичайна цена средно за последните 3 месеца и най-ниската за периода.

С тях приложението казва дали промоцията е истинска („−30%“, но обичайно струва колкото сега)
и кога си струва да се заредиш (най-ниската цена от 3 месеца).

Състояние (публикува се в сайта, свалят се обратно на следващия ден):
  history.json  {"days": ["2026-09-06", ...], "h": {"верига|код": [[ден, обичайна, най-ниска], ...]}}
                записва се само при промяна на цената
Изход за приложението:
  stats.json    {"верига|код": [средна обичайна, най-ниска, дни с данни, средно платена (с промоциите)]}
                — само при поне 14 дни

Първия път историята се попълва назад от архивите на КЗП (по един ден на всеки --step дни).
Цените на онлайн магазините (eBag, BulMag...) се трупат от днес нататък.

    python ingest/history.py [--backfill-days 92] [--step 2]
"""
from __future__ import annotations

import argparse
import json
import statistics
import sys
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from kolkostruva_ingest import COL_CODE, COL_PRICE, COL_PROMO, chain_of, get_archive, num, read_rows  # noqa: E402

WINDOW = 90  # дни за средната цена
KEEP = 130  # колко назад пазим историята
MIN_DAYS = 14  # по-малко дни данни — не казваме нищо


def snapshot_today(out: Path) -> dict[str, tuple[float, float]]:
    """{ключ: (обичайна, най-ниска)} от днешните данни: КЗП (медиана по страната) + онлайн каталозите."""
    catalog = json.loads((out / "catalog.json").read_text(encoding="utf-8"))
    promo: dict[str, list[float]] = defaultdict(list)
    for f in (out / "prices").glob("*.json"):
        for x in json.loads(f.read_text(encoding="utf-8")):
            if x.get("s") and x["s"] < x["p"]:
                promo[f"{x['c']}|{x['k']}"].append(x["s"])
    snap = {}
    for p in catalog:
        key = f"{p['c']}|{p['k']}"
        r = p["p"]
        e = min(r, statistics.median(promo[key])) if promo.get(key) else r
        snap[key] = (round(r, 2), round(e, 2))
    return snap


def snapshot_archive(day: str, cache: Path) -> dict[str, tuple[float, float]]:
    """Същото от архива на КЗП за даден ден (само основните стоки — онлайн каталозите нямат история)."""
    zf = get_archive(day, cache)
    retail: dict[str, list[float]] = defaultdict(list)
    promo: dict[str, list[float]] = defaultdict(list)
    for name in zf.namelist():
        cid = chain_of(name)
        if not cid:
            continue
        for row in read_rows(zf, name):
            code = (row.get(COL_CODE) or "").strip()
            price, pr = num(row.get(COL_PRICE, "")), num(row.get(COL_PROMO, ""))
            if not code or price <= 0:
                continue
            key = f"{cid}|{code}"
            retail[key].append(price)
            if 0 < pr < price:
                promo[key].append(pr)
    snap = {}
    for key, rs in retail.items():
        r = statistics.median(rs)
        e = min(r, statistics.median(promo[key])) if promo.get(key) else r
        snap[key] = (round(r, 2), round(e, 2))
    return snap


def add(hist: dict, days: list[str], day: str, snap: dict[str, tuple[float, float]]) -> None:
    """Добавя деня (дните са подредени; ден по-стар от последния се вмъква само в празна история)."""
    if day in days:
        return
    days.append(day)
    di = len(days) - 1
    for key, (r, e) in snap.items():
        rows = hist.setdefault(key, [])
        if not rows or rows[-1][1] != r or rows[-1][2] != e:
            rows.append([di, r, e])


def stats(hist: dict, days: list[str], today: str) -> dict[str, list]:
    t = date.fromisoformat(today)
    start = t - timedelta(days=WINDOW)
    dd = [date.fromisoformat(d) for d in days]
    out = {}
    for key, rows in hist.items():
        total = weighted = weighted_e = 0.0
        low = None
        first = None
        for i, (di, r, e) in enumerate(rows):
            a = dd[di]
            b = dd[rows[i + 1][0]] if i + 1 < len(rows) else t + timedelta(days=1)
            a2, b2 = max(a, start), min(b, t + timedelta(days=1))
            n = (b2 - a2).days
            if n <= 0:
                continue
            first = first or a2
            total += n
            weighted += r * n
            weighted_e += e * n
            low = e if low is None else min(low, e)
        if total >= MIN_DAYS and low is not None:
            out[key] = [round(weighted / total, 2), round(low, 2), int(total), round(weighted_e / total, 2)]
    return out


def prune(hist: dict, days: list[str], today: str) -> tuple[dict, list[str]]:
    """Маха дните по-стари от KEEP (последната цена преди границата остава — тя важи и след нея)."""
    cut = (date.fromisoformat(today) - timedelta(days=KEEP)).isoformat()
    keep_from = next((i for i, d in enumerate(days) if d >= cut), len(days))
    if keep_from == 0:
        return hist, days
    new_days = days[keep_from - 1 :]
    shift = keep_from - 1
    new_hist = {}
    for key, rows in hist.items():
        old = [r for r in rows if r[0] < keep_from]
        kept = ([[0, *old[-1][1:]]] if old else []) + [[r[0] - shift, r[1], r[2]] for r in rows if r[0] >= keep_from]
        if kept:
            new_hist[key] = kept
    return new_hist, new_days


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=HERE.parent / "data" / "v1")
    ap.add_argument("--cache", type=Path, default=HERE / "cache")
    ap.add_argument("--backfill-days", type=int, default=92)
    ap.add_argument("--step", type=int, default=2)
    args = ap.parse_args()
    out: Path = args.out

    path = out / "history.json"
    state = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"days": [], "h": {}}
    days: list[str] = state["days"]
    hist: dict = state["h"]
    meta = json.loads((out / "meta.json").read_text(encoding="utf-8"))
    # Денят на данните (КЗП публикува вчерашния), не денят на пускането.
    kzp_dates = [c.get("date") for c in meta.get("chains", {}).values() if c.get("date")]
    today = max(kzp_dates) if kzp_dates else datetime.now(timezone.utc).date().isoformat()

    if not days:
        t = date.fromisoformat(today)
        back = [(t - timedelta(days=n)).isoformat() for n in range(args.backfill_days, 0, -args.step)]
        print(f"История: попълвам назад {len(back)} дни от архивите на КЗП ({back[0]} … {back[-1]})", flush=True)
        for d in back:
            try:
                add(hist, days, d, snapshot_archive(d, args.cache))
                (args.cache / f"{d}.zip").unlink(missing_ok=True)  # не трупаме стотици MB
            except Exception as e:
                print(f"  {d}: пропускам ({e})", file=sys.stderr)

    if days and today <= days[-1]:
        print(f"История: {today} вече е записан")
    else:
        add(hist, days, today, snapshot_today(out))
    hist, days = prune(hist, days, today)
    st = stats(hist, days, today)

    def dump(name: str, obj) -> None:
        (out / name).write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    dump("history.json", {"days": days, "h": hist})
    dump("stats.json", st)
    print(f"История: {len(days)} дни ({days[0]} … {days[-1]}), {len(hist)} продукта; средни цени за {len(st)}")


if __name__ == "__main__":
    main()
