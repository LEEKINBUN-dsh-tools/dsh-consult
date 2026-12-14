/** Build host ESM + client CJS bundle + declarations. The host half imports no
 * DSH runtime packages (only node built-ins); the client half takes React from
 * the page's module table. */
import { build } from 'esbuild'
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

mkdirSync('lib', { recursive: true })

// KaTeX ships CSS + fonts; the client renders math and the host serves these
// assets from /dsh-consult/assets so the tab works offline.
rmSync('lib/katex', { recursive: true, force: true })
mkdirSync('lib/katex/fonts', { recursive: true })
cpSync('node_modules/katex/dist/katex.min.css', 'lib/katex/katex.css')
for (const file of readdirSync('node_modules/katex/dist/fonts')) {
  if (file.endsWith('.woff2')) cpSync(`node_modules/katex/dist/fonts/${file}`, `lib/katex/fonts/${file}`)
}

await build({
  entryPoints: ['src/host/index.ts'],
  outfile: 'lib/index.js',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: ['node22'],
  sourcemap: true,
  external: ['undici'],
  logLevel: 'info',
})

await build({
  entryPoints: ['src/client/index.ts'],
  outfile: 'lib/client.js',
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['es2022'],
  sourcemap: true,
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'scheduler'],
  banner: {
    js: "window.__ModuleLoader__.load({ id: 'dsh-consult', factory: (require) => { var module = { exports: {} }; var exports = module.exports;",
  },
  footer: {
    js: 'return module.exports; } });',
  },
  logLevel: 'info',
})

execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json'], { stdio: 'inherit' })