import { build } from 'vite'
import vue from '@vitejs/plugin-vue'
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const compiled = resolve(root, '.build')
await build({
  configFile: false,
  root,
  plugins: [vue()],
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
    __VUE_OPTIONS_API__: true,
    __VUE_PROD_DEVTOOLS__: false,
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false,
  },
  build: {
    outDir: compiled,
    emptyOutDir: true,
    lib: { entry: resolve(root, 'src/main.ts'), name: 'HeatingWorld', formats: ['iife'], fileName: () => 'scene.js' },
    rollupOptions: { output: { inlineDynamicImports: true } },
    cssCodeSplit: false,
    sourcemap: false,
    minify: 'esbuild',
  },
})
const script = (await readFile(resolve(compiled, 'scene.js'), 'utf8')).replace(/<\/script/gi, '<\\/script')
const styles = (await readFile(resolve(compiled, 'style.css'), 'utf8')).replace(/<\/style/gi, '<\\/style')
const licenses = await Promise.all((await readdir(resolve(root, 'licenses'))).sort().map(async name => name + '\n' + await readFile(resolve(root, 'licenses', name), 'utf8')))
const notice = licenses.join('\n\n').replace(/--/g, '—')
const html = '<!doctype html>\n<html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#e8e3d8"><title>供热小世界</title><link rel="icon" href="data:,"><style>' + styles + '</style></head><body><div id="app"><p style="padding:24px">正在准备供热小世界…</p></div><noscript>请在支持 JavaScript 与 WebGL 2 的浏览器中打开。</noscript><script>' + script + '</script>\n<!-- Third-party licenses\n' + notice + '\n-->\n</body></html>\n'
await mkdir(resolve(root, 'dist'), { recursive: true })
const target = resolve(root, 'dist', '供热小世界.html')
await writeFile(target, html, 'utf8')
console.log('Created standalone HTML: ' + target)
