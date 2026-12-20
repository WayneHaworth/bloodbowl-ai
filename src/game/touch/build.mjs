// Run from the project root. This independent build never publishes the desktop viewer.
// The preview helper needs only the shared pathfinder. Skip the league registry here.
import { build } from 'vite';
import path from 'node:path';
import fs from 'node:fs';
const out = path.resolve('dist/touch');
const root = path.resolve('src/game/touch');
const retired = ['tabletop', 'broadcast', 'commander', 'thumb'];
await build({
  configFile: false,
  root,
  base: './',
  plugins: [
    {
      name: 'standalone-match',
      enforce: 'pre',
      transform(src, id) {
        if (id.replaceAll('\\', '/').endsWith('/game/preview.ts'))
          return src.replaceAll('../bots/index.ts', '../bots/kit/pathfind.ts');
      },
    },
  ],
  build: { target: 'es2022', outDir: out, emptyOutDir: true, assetsInlineLimit: 0 },
});
for (const lib of ['three', 'cannon-es']) {
  fs.copyFileSync(path.join('node_modules', lib, 'LICENSE'), path.join(out, lib + '-LICENSE.txt'));
}
const page = fs.readFileSync(out + '/index.html', 'utf8').replaceAll('"./assets/', '"../assets/');
fs.mkdirSync(out + '/apprentice', { recursive: true });
fs.writeFileSync(out + '/apprentice/index.html', page);
for (const name of retired) {
  fs.mkdirSync(out + '/' + name, { recursive: true });
  fs.writeFileSync(out + '/' + name + '/index.html', redirect('../apprentice/'));
}
fs.writeFileSync(out + '/index.html', redirect('./apprentice/'));
function redirect(href) {
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Apprentice</title>' +
    '<meta http-equiv="refresh" content="0;url=' +
    href +
    '"></head><body>' +
    '<a href="' +
    href +
    '">Play Apprentice against GPT v6</a></body></html>\n'
  );
}
