// Export the synthetic preview as one offline HTML file. No browser, API,
// model, credentials or real business data is involved.
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const destination = resolve(process.argv[2] || resolve(root, '.tmp-ci-cache/harness-workspace-preview.html'));
const result = await build({
  absWorkingDir: root, entryPoints: ['tools/harness-workspace-preview/main.tsx'],
  bundle: true, write: false, outfile: 'preview.js', format: 'iife', platform: 'browser',
  target: ['es2022'], jsx: 'automatic', minify: true, legalComments: 'inline',
  define: { 'process.env.NODE_ENV': '"production"' },
});
const script = result.outputFiles.find((file) => file.path.endsWith('.js'))?.text;
const style = result.outputFiles.find((file) => file.path.endsWith('.css'))?.text;
if (!script || !style) throw new Error('Preview output missing');
const notices = [['BoardUI', 'public/licenses/BoardUI-MIT.txt'],
  ['React', 'node_modules/react/LICENSE'], ['React DOM', 'node_modules/react-dom/LICENSE'],
  ['Scheduler', 'node_modules/scheduler/LICENSE'], ['Lucide React', 'node_modules/lucide-react/LICENSE']];
const license = (await Promise.all(notices.map(async ([name, path]) => name + '\n\n' + await readFile(resolve(root, path), 'utf8')))).join('\n\n--------------------\n\n');
const escapeText = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const inlineScript = script.replaceAll('/licenses/BoardUI-MIT.txt', '#boardui-license').replaceAll('</script', '<\\/script');
const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Libereal · 四模块交互预览</title><style>'
  + style + '</style></head><body><div id="root"></div><details id="boardui-license" style="margin:24px auto;max-width:1200px;font:12px/1.7 monospace;color:#73788b"><summary>BoardUI 与预览依赖 · 完整开源许可</summary><pre style="white-space:pre-wrap">'
  + escapeText(license) + '</pre></details><script>' + inlineScript + '</script></body></html>';
await mkdir(dirname(destination), { recursive: true });
await writeFile(destination, html);
console.log(JSON.stringify({ path: destination, bytes: Buffer.byteLength(html), synthetic: true, offline: true }));
