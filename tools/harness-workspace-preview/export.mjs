// Export the synthetic preview as one offline HTML file. No browser, API,
// model, credentials or real business data is involved.
import { build } from 'esbuild';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import './build-styles.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const destination = resolve(process.argv[2] || resolve(root, '.tmp-ci-cache/harness-workspace-preview.html'));
const result = await build({
  absWorkingDir: root, entryPoints: ['tools/harness-workspace-preview/main.tsx'],
  bundle: true, write: false, outfile: 'preview.js', format: 'iife', platform: 'browser',
  target: ['es2022'], jsx: 'automatic', minify: true, legalComments: 'inline', metafile: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  // Only the offline artifact substitutes native anchors for Next routing.
  // The product continues to import the actual upstream Breadcrumb component.
  plugins: [{ name: 'offline-navigation', setup(builder) {
    builder.onResolve({ filter: /^next\/link$/ }, () => ({ path: 'link', namespace: 'offline' }));
    builder.onLoad({ filter: /.*/, namespace: 'offline' }, () => ({
      contents: 'import {createElement} from "react"; export default function Link(props){return createElement("a",props);}',
      loader: 'js', resolveDir: root,
    }));
  } }],
});
const script = result.outputFiles.find((file) => file.path.endsWith('.js'))?.text;
const style = result.outputFiles.find((file) => file.path.endsWith('.css'))?.text;
if (!script || !style) throw new Error('Preview output missing');
const notices = new Map([
  ['BoardUI', await readFile(resolve(root, 'public/licenses/BoardUI-MIT.txt'), 'utf8')],
  ['Inter variable font', await readFile(resolve(root, 'public/licenses/Inter-OFL.txt'), 'utf8')],
]);
// Derive notices from the actual bundle, so adding a component cannot silently
// leave its shipped dependency license behind. Retain package NOTICE as well.
const packages = new Map();
async function licenseFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const parts = await Promise.all(entries.map(async (entry) => {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory() && entry.name !== 'node_modules') return licenseFiles(path);
    return entry.isFile() && /^(licen[sc]e|copying|copyright|notice)(?:[.-]|$)/i.test(entry.name) ? [path] : [];
  }));
  return parts.flat();
}
const shippedInputs = new Set(Object.values(result.metafile.outputs).flatMap((output) =>
  Object.entries(output.inputs).filter(([, detail]) => detail.bytesInOutput > 0).map(([path]) => path)));
for (const input of shippedInputs) {
  if (!input.includes('node_modules/')) continue;
  let directory = dirname(resolve(root, input));
  while (directory !== root && directory !== dirname(directory)) {
    try {
      const pkg = JSON.parse(await readFile(resolve(directory, 'package.json'), 'utf8'));
      if (pkg.name) { packages.set(directory, pkg); break; }
    } catch { /* Intermediate source directories don't have package manifests. */ }
    directory = dirname(directory);
  }
}
for (const [directory, pkg] of packages) {
  const paths = await licenseFiles(directory);
  // This exact npm package omits its License file. The pinned upstream notice
  // is retained locally; don't assume the package is MIT or silently skip it.
  if (!paths.length && pkg.name === '@remixicon/react' && pkg.version === '4.9.0') {
    notices.set(pkg.name + '@' + pkg.version, await readFile(resolve(root, 'public/licenses/Remix-Icon-License.txt'), 'utf8'));
    continue;
  }
  if (!paths.length) throw new Error('Missing bundled dependency license: ' + pkg.name);
  const content = (await Promise.all(paths.map(async (path) => path.slice(directory.length + 1) + '\n\n' + await readFile(path, 'utf8')))).join('\n\n');
  notices.set(pkg.name + '@' + pkg.version, content);
}
const license = [...notices].sort(([a], [b]) => a.localeCompare(b)).map(([name, content]) => name + '\n\n' + content).join('\n\n--------------------\n\n');
const escapeText = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const inlineScript = script.replaceAll('/licenses/BoardUI-MIT.txt', '#boardui-license').replaceAll('/licenses/Inter-OFL.txt', '#boardui-license').replaceAll('</script', '<\\/script');
const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Libereal · 四模块交互预览</title><style>'
  + style + '</style></head><body><div id="root"></div><details id="boardui-license" style="margin:24px auto;padding:0 16px;max-width:1200px;font:12px/1.7 monospace;color:#737373"><summary>BoardUI、Inter 与预览依赖 · 完整开源许可</summary><pre style="white-space:pre-wrap">'
  + escapeText(license) + '</pre></details><script>' + inlineScript + '</script></body></html>';
await mkdir(dirname(destination), { recursive: true });
await writeFile(destination, html);
console.log(JSON.stringify({ path: destination, bytes: Buffer.byteLength(html), synthetic: true, offline: true, licenseNotices: notices.size }));
