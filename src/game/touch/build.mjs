// Run from the project root. This independent build never publishes the desktop viewer.
// The preview helper needs only the shared pathfinder. Skip the league registry here.
import { build } from 'vite';
import path from 'node:path';
import fs from 'node:fs';
const out = path.resolve('dist/touch');
const root = path.resolve('src/game/touch');
const names = ['tabletop', 'broadcast', 'commander', 'thumb', 'apprentice'];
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
const page = fs
  .readFileSync(out + '/index.html', 'utf8')
  .replaceAll('"./assets/', '"../assets/')
  .replace('<body>', '<body data-base="../">');
for (const name of names) {
  fs.mkdirSync(out + '/' + name, { recursive: true });
  fs.writeFileSync(out + '/' + name + '/index.html', page);
}
fs.writeFileSync(
  out + '/index.html',
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="0;url=./tabletop/"><title>Sevens Match Lab</title></head><body style="background:#191512"><a style="color:white" href="./tabletop/">Play against GPT v6</a></body></html>\n',
);
