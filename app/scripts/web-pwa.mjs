// След `expo export -p web`: прави уеб версията „инсталируема“ — на iPhone (Safari → Сподели →
// „Добави към началния екран“) и на Android (Chrome → „Инсталирай“). Отваря се на цял екран, с икона.
//
//   node scripts/web-pwa.mjs <папка от export> <базов път, напр. /koshnica>
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, base = ''] = process.argv.slice(2);
if (!dir) {
  console.error('Употреба: node scripts/web-pwa.mjs <папка> [/базов-път]');
  process.exit(1);
}
const b = base.replace(/\/$/, '');
const GREEN = '#0E7C66';

writeFileSync(
  join(dir, 'manifest.webmanifest'),
  JSON.stringify(
    {
      name: 'Инфлаченко',
      short_name: 'Инфлаченко',
      description: 'Къде е най-евтина твоята кошница тази седмица',
      lang: 'bg',
      start_url: `${b}/`,
      scope: `${b}/`,
      display: 'standalone',
      orientation: 'portrait',
      background_color: '#F2F5F4',
      theme_color: GREEN,
      icons: [
        { src: `${b}/icon-192.png`, sizes: '192x192', type: 'image/png' },
        { src: `${b}/icon-512.png`, sizes: '512x512', type: 'image/png' },
        { src: `${b}/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    null,
    2,
  ),
);

const index = join(dir, 'index.html');
let html = readFileSync(index, 'utf8');
const head = [
  `<link rel="manifest" href="${b}/manifest.webmanifest">`,
  `<link rel="apple-touch-icon" href="${b}/apple-touch-icon.png">`,
  `<meta name="theme-color" content="${GREEN}">`,
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">',
  '<meta name="apple-mobile-web-app-title" content="Инфлаченко">',
  '<meta name="description" content="Къде е най-евтина твоята кошница тази седмица">',
].join('\n    ');
if (!html.includes('rel="manifest"')) html = html.replace('</head>', `    ${head}\n  </head>`);
html = html.replace(/<html lang="[^"]*"/, '<html lang="bg"');
// iPhone: съдържанието да не влиза под изрязването на екрана.
html = html.replace(/<meta name="viewport" content="([^"]*)"/, (m, c) =>
  c.includes('viewport-fit') ? m : `<meta name="viewport" content="${c}, viewport-fit=cover"`,
);
writeFileSync(index, html);
// GitHub Pages: всеки адрес вътре в приложението (напр. /koshnica/stores) да отваря приложението.
copyFileSync(index, join(dir, '404.html'));
console.log(`Уеб версията е готова за инсталиране (${b || '/'})`);
