// Копира данните от ../data/v1 (изхода на ingest/kolkostruva_ingest.py) в public/data/v1,
// за да ги сервира dev сървърът на Expo — за браузъра и за телефона с Expo Go.
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, '..', 'data', 'v1');
const dst = join(root, 'public', 'data', 'v1');
if (!existsSync(join(src, 'meta.json'))) {
  console.error(`Няма данни в ${src}. Пусни първо: python ingest/kolkostruva_ingest.py`);
  process.exit(1);
}
// fs.cpSync в Node 24 на Windows се срива при кирилица в пътя, затова копираме ръчно.
function copyDir(from, to) {
  mkdirSync(to, { recursive: true });
  for (const e of readdirSync(from, { withFileTypes: true })) {
    const a = join(from, e.name);
    const b = join(to, e.name);
    if (e.isDirectory()) copyDir(a, b);
    else copyFileSync(a, b);
  }
}
rmSync(dst, { recursive: true, force: true });
copyDir(src, dst);
console.log(`Данните са копирани в ${dst}`);
