import { build as bundle } from 'esbuild'
import { build as vite } from 'vite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../', import.meta.url))
const out = path.join(root, 'build')
await Promise.all(['main','preload'].map(entry => bundle({
  entryPoints: [path.join(root, 'apps/desktop', entry, 'index.ts')],
  outfile: path.join(out, entry + '.cjs'), format: 'cjs', bundle: true,
  platform: 'node', external: ['electron'], target: 'node22',
  legalComments: 'inline', logLevel: 'info',
})))
await bundle({
  entryPoints:[path.join(root,'packages/bridge/src/stdio.ts')],
  outfile:path.join(out,'stdio.cjs'),format:'cjs',bundle:true,platform:'node',target:'node22',
})
await vite({
  configFile: false,
  root: path.join(root, 'apps/desktop/renderer'),
  base: './',
  build: { outDir: path.join(out, 'renderer'), emptyOutDir: true, target: 'es2022' },
})
