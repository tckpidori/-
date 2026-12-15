/** Полный адрес картинки из public/art: работает и в корне сайта, и из подпапки. */
export const art = (path: string) => new URL(`art/${path}`, document.baseURI).href;
