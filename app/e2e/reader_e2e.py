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


def saved():
    s = adb("shell", "cat", STORE, check=False)
    return json.loads(s) if s.startswith("{") else None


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
# Първо: по време на четене минаваме в друго приложение. Четецът трябва да спре и да не пипа нищо там.
# Сменяме, докато чете списък. Точно при отваряне на категория не се различава от категория, която води към друго приложение:
# тогава четецът прави едно „назад“ и продължава.
wait("втората категория", lambda: log(r"отворена (Замразени храни)"), 120)
time.sleep(3)
adb("shell", "am", "start", "-W", "-a", "android.settings.SETTINGS")
wait("спиране извън магазина", lambda: log(r"край: (места=.*)"), 40)
time.sleep(10)
front = re.findall(r"(?:mCurrentFocus|topResumedActivity)=?.*", adb("shell", "dumpsys", "activity", "activities"))
print("отпред след спирането:", front[:1])
if not front or "settings" not in front[0].lower():
    shot("fail")
    sys.exit("Четецът е пипал извън приложението на магазина")
# Пак отначало: прекъснатото четене се затваря и се пуска ново.
adb("shell", "am", "force-stop", "bg.koshnica.testshop")
adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", "koshnica://apps", APP)
time.sleep(25)  # прекъснатото се затваря само и се обработва
first = saved()
print("от прекъснатото:", len(first["offers"]) if first else 0, "оферти")
xy = wait("бутонът „Обнови“ пак", lambda: find("Обнови"), 60)
time.sleep(4)
adb("logcat", "-c")
tap(xy)
# Четецът тръгва сам и се ориентира: менюта, списъци, страници.
wait("първото прочетено място", lambda: log(r"място (.*): страници"), 120)
shot("2-place")
end = wait("край на обхождането", lambda: log(r"край: (места=.*)"), 1500)
shot("3-walked")
print("край:", end)
trace = adb("logcat", "-d", "-s", "StoreReader:*", "TestShop:*")
print("\n".join(x[33:] for x in trace.splitlines() if "бутон" not in x))
if "ЗАБРАНЕНО" in trace:
    sys.exit("Четецът е натиснал нещо, което не бива")
if "пропуснати=[]" not in end or "цяло=true" not in end or "снимки=[Коледен" not in end:
    sys.exit("Обхождането не е пълно")
if not re.search(r"място Седмичен.*: страници=8 .*с цени=8 от 8", trace) or not re.search(r"място Коледен.*: страници=[4-8] ", trace):
    sys.exit("Страниците не са разлистени, както трябва")
if "отворена Кафетерия" not in trace:
    sys.exit("Няма втори опит за категорията, която не се отвори")
# Подкатегориите: всички табове (и тези, които не се виждат), „Виж всички“, лентите настрани, „Зареди още“, малкото меню.
need = ["таб " + t for t in ["Свинско", "Телешко", "Риба", "Колбаси", "Кайма", "Агнешко"]] + [
    "виж всички Хляб", "зареди още", "отворена Шоколад", "отворена Бисквити", "отворена Чипс"]
lost = [x for x in need if x not in trace]
if lost:
    sys.exit(f"Подкатегориите не са обходени: {lost}")
xy = wait("бутонът „Готово“", lambda: log(r"бутон DONE stop (\d+) (\d+)"), 20)
shot("4-done")
tap(xy)


def newer():
    s = saved()
    return s if s and (not first or s["apps"] != first["apps"]) else None


data = wait("обработката в Инфлаченко", newer, 180)
time.sleep(5)
shot("5-result")
got = {(o["t"], o["u"]): (o["cp"], o["op"]) for o in data["offers"]}
kinds = ["Шампоан", "Душ гел", "Препарат", "Омекотител", "Паста за зъби", "Сапун"]
want = {
    (f"{kinds[i % 6]} Марка{chr(ord('А') + i // 6)}", f"{200 + i} мл"): ((300 + 3 * i) / 100, (400 + 4 * i) / 100)
    for i in range(113)  # 94..112: в табовете, в лентите настрани и в „Виж всички“
}
missing = [k for k in want if k not in got]
wrong = [(k, got[k], want[k]) for k in want if k in got and got[k] != want[k]]
extra = [k for k in got if k not in want]
print(f"оферти: {len(got)} от {len(want)}; липсват {missing}; грешни {wrong}; излишни {extra}")
if missing or wrong or extra:
    sys.exit(1)
prefs = adb("shell", "grep", "-rl", "apps-reminder-0-bg.koshnica.testshop", f"/data/data/{APP}/", check=False)
print("насрочено напомняне:", prefs.strip() or "НЯМА")
if not prefs.strip():
    sys.exit("Напомнянето „Обнови“ не е насрочено")

# Магазин, чиито брошури идват от сайта (като BILLA): четецът ги прескача, а на отворена брошура казва, че я има.
SHOP = "bg.koshnica.testshop"
adb("shell", "am", "force-stop", SHOP)
adb("shell", "monkey", "-p", SHOP, "-c", "android.intent.category.LAUNCHER", "1")
tab = wait("менюто на тестовия магазин", lambda: find("Брошура"), 40)
adb("shell", "am", "force-stop", SHOP)
adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", "koshnica://apps?web=100", APP)
xy = wait("бутонът „Прочети и приложението“", lambda: find("Прочети и приложението"), 60)
shot("6-web")
time.sleep(4)
adb("logcat", "-c")
tap(xy)
end = wait("край без брошурите", lambda: log(r"край: (места=.*)"), 300)
print("без брошурите:", end)
if "места=2 " not in end or log(r"(отворена|отворен каталог)"):
    sys.exit("Четецът е разлиствал брошури, които ги има от сайта")
xy = wait("бутонът „Още“", lambda: log(r"бутон DONE go (\d+) (\d+)"), 20)
tap(tab)
time.sleep(2)
tap(xy)
wait("съобщението за брошура от сайта", lambda: log(r"(отворена е брошура, която вече я има)"), 20)
time.sleep(1)
shot("7-known")
print("ЧЕТЕЦЪТ РАБОТИ")
