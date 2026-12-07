"""Проверка на четеца на емулатор: отваря тестовия магазин, натиска „Чети“ и сравнява прочетеното с истината."""
import json
import re
import subprocess
import sys
import time

APP = "bg.koshnica.app"
SERVICE = f"{APP}/expo.modules.storereader.StoreReaderService"
STORE = f"/data/data/{APP}/files/app-offers.json"


def adb(*a, check=True):
    r = subprocess.run(["adb", *a], capture_output=True, text=True, encoding="utf-8", errors="replace")
    if check and r.returncode:
        raise SystemExit(f"adb {a}: {r.stdout}{r.stderr}")
    return r.stdout


def shot(name):
    with open(f"{name}.png", "wb") as f:
        f.write(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True).stdout)


def wait(what, fn, sec):
    end = time.time() + sec
    while time.time() < end:
        v = fn()
        if v:
            return v
        time.sleep(2)
    shot("fail")
    print(adb("logcat", "-d", "-s", "StoreReader:*", "AndroidRuntime:E", "ReactNativeJS:*"))
    raise SystemExit(f"НЕ СТАНА: {what}")


def log(pattern):
    m = re.findall(pattern, adb("logcat", "-d", "-s", "StoreReader:*", "TestShop:*"))
    return m[-1] if m else None


def tap(xy):
    adb("shell", "input", "tap", *map(str, xy))


def find(label):
    adb("shell", "uiautomator", "dump", "/sdcard/ui.xml", check=False)
    xml = adb("shell", "cat", "/sdcard/ui.xml", check=False)
    m = re.search(rf'(?:text|content-desc)="{label}"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', xml)
    if not m:
        return None
    a, b, c, d = map(int, m.groups())
    return (a + c) // 2, (b + d) // 2


adb("root")
time.sleep(3)
adb("wait-for-device")
adb("install", "-r", "e2e/testshop/out/testshop.apk")
adb("shell", "settings", "put", "secure", "enabled_accessibility_services", SERVICE)
adb("shell", "settings", "put", "secure", "accessibility_enabled", "1")
adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", "koshnica://apps", APP)
xy = wait("бутонът „Обнови“", lambda: find("Обнови"), 90)
shot("1-apps")
time.sleep(4)  # uiautomator спира услугите за достъпност, докато чете екрана
adb("logcat", "-c")
tap(xy)
# Четецът тръгва сам: отваря „Брошура“ и минава всички категории.
wait("първата категория", lambda: log(r"категория (.*): стъпки"), 120)
shot("2-category")
print("категории:", wait("край на категориите", lambda: log(r"край: (.*)"), 900))
shot("3-walked")
promo = log(r"промо (\d+) (\d+)")
again = wait("бутонът „Още“", lambda: log(r"бутон DONE go (\d+) (\d+)"), 10)
opened = re.findall(r"отворена (.*)", adb("logcat", "-d", "-s", "TestShop:*"))
print("отворени:", [x.strip() for x in opened])
if not log(r"край: категории=16 пропуснати=\[\]"):
    print("ГРЕШКА: не са минати всички 16 категории")
    print(adb("logcat", "-d", "-s", "StoreReader:*", "TestShop:*"))
    sys.exit(1)
if log(r"ЗАБРАНЕНО.*"):
    sys.exit("Четецът е натиснал нещо извън категориите")
# Обикновен списък без категории: „Още“ чете само отворения екран.
adb("logcat", "-c")
tap(promo)
time.sleep(1)
tap(again)
print("прочетено:", wait("край на списъка", lambda: log(r"край: (.*)"), 300))
xy = wait("бутонът „Готово“", lambda: log(r"бутон DONE stop (\d+) (\d+)"), 20)
shot("4-done")
tap(xy)


def saved():
    s = adb("shell", "cat", STORE, check=False)
    return json.loads(s) if s.startswith("{") else None


data = wait("обработката в Инфлаченко", saved, 180)
time.sleep(5)
shot("5-result")
got = {(o["t"], o["u"]): (o["cp"], o["op"]) for o in data["offers"]}
kinds = ["Шампоан", "Душ гел", "Препарат", "Омекотител", "Паста за зъби", "Сапун"]
want = {
    (f"{kinds[i % 6]} Марка{chr(ord('А') + i // 6)}", f"{200 + i} мл"): ((300 + 3 * i) / 100, (400 + 4 * i) / 100)
    for i in range(72)
}
missing = [k for k in want if k not in got]
wrong = [(k, got[k], want[k]) for k in want if k in got and got[k] != want[k]]
extra = [k for k in got if k not in want]
print(f"оферти: {len(got)} от {len(want)}; липсват {missing}; грешни {wrong}; излишни {extra}")
if missing or wrong or extra:
    sys.exit(1)
if log(r"ЗАБРАНЕНО.*"):
    sys.exit("Четецът е натиснал нещо извън категориите")
prefs = adb("shell", "grep", "-rl", "apps-reminder-0-bg.koshnica.testshop", f"/data/data/{APP}/", check=False)
print("насрочено напомняне:", prefs.strip() or "НЯМА")
if not prefs.strip():
    sys.exit("Напомнянето „Обнови“ не е насрочено")
print("ЧЕТЕЦЪТ РАБОТИ")
