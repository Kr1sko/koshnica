"""Последна проверка преди публикуване: запис без име/код събаря вече инсталираното приложение.

Ако нещо липсва, процесът спира и на сайта остават предишните данни.

    python ingest/check.py [папка с данните]
"""
import json
import sys
from pathlib import Path

NEED = {
    "catalog.json": (None, ("c", "k", "n")),
    "brochures.json": ("offers", ("c", "k", "t")),
    "last.json": ("items", ("c", "k", "t")),
    "cities.json": (None, ("code", "name")),
}


def main() -> int:
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "data" / "v1"
    bad = 0
    for name, (key, fields) in NEED.items():
        data = json.loads((root / name).read_text(encoding="utf-8"))
        items = data[key] if key else data
        wrong = [it for it in items if any(not isinstance(it.get(f), str) or not it[f].strip() for f in fields)]
        print(f"{name}: {len(items)} записа, непълни {len(wrong)}")
        for it in wrong[:5]:
            print("   ", json.dumps(it, ensure_ascii=False))
        bad += len(wrong) + (not items)
    return 1 if bad else 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
