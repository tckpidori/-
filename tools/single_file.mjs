/* Операция одним HTML-файлом: код, стили, шрифты и картинки внутри. Открывается двойным щелчком, без сервера и интернета.
   Запуск: npm run build:file — собирает dist-operation и складывает файл туда же, куда указан первый аргумент. */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIST = 'dist-operation';
const out = process.argv[2] ?? join(DIST, 'Liniya-fronta-operaciya.html');
const page = readFileSync(join(DIST, 'operation.html'), 'utf8');
const pick = (re) => {
  const m = page.match(re);
  if (!m) throw new Error(`В ${DIST}/operation.html нет ${re}`);
  return m;
};
const [scriptTag, scriptFile] = pick(/<script type="module"[^>]*src="\.\/([^"]+)"[^>]*><\/script>/);
const [styleTag, styleFile] = pick(/<link rel="stylesheet"[^>]*href="\.\/([^"]+)"[^>]*>/);

// Все нужные браузеры знают woff2: запасной woff только раздувал бы файл.
const css = readFileSync(join(DIST, styleFile), 'utf8')
  .replace(/,\s*url\([^)]*\.woff\)\s*format\(["']?woff["']?\)/g, '')
  .replace(/url\(\.\/([^)]+\.woff2)\)/g, (_, f) => `url(data:font/woff2;base64,${readFileSync(join(DIST, 'assets', f)).toString('base64')})`);
if (/url\(\.?\//.test(css)) throw new Error('В стилях остались ссылки на файлы');

const art = Object.fromEntries(
  readdirSync(join(DIST, 'art'), { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name))
    .map((f) => [f.slice(join(DIST, 'art').length + 1).replaceAll('\\', '/'), readFileSync(f).toString('base64')]),
);
const js = readFileSync(join(DIST, scriptFile), 'utf8').replaceAll('</script', '<\\/script');
const unpack = `
window.__ART__ = {};
for (const [path, data] of Object.entries(JSON.parse(document.getElementById('art').textContent)))
  window.__ART__[path] = URL.createObjectURL(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'image/webp' }));
document.getElementById('art').remove();`;

const html = page
  .replace(/\s*<meta name="claude:search"[^>]*>/, '')
  .replace(scriptTag, '')
  .replace(styleTag, () => `<style>${css}</style>`)
  .replace(
    '</body>',
    () => `<script type="application/json" id="art">${JSON.stringify(art)}</script>\n<script>${unpack}</script>\n<script type="module">${js}</script>\n</body>`,
  );
writeFileSync(out, html);
console.log(`${out}: ${(Buffer.byteLength(html) / 1e6).toFixed(1)} МБ, картинок ${Object.keys(art).length}`);
