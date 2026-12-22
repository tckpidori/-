/** Полный адрес картинки из public/art: работает и в корне сайта, и из подпапки. */
// В сборке одним файлом (tools/single_file.mjs) картинки лежат внутри страницы.
const inlined = (globalThis as { __ART__?: Record<string, string> }).__ART__;
export const art = (path: string) => inlined?.[path] ?? new URL(`art/${path}`, document.baseURI).href;
