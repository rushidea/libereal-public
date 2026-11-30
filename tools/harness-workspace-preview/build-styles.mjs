// Compile the pinned BoardUI design system without leaking its reset, tokens,
// utilities or animations into the existing storefront. Keep upstream CSS intact.
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';
import selectorParser from 'postcss-selector-parser';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('../..', import.meta.url));
const source = resolve(root, 'src/components/boardui/styles/globals.css');
const destination = resolve(root, 'src/components/boardui/styles/scoped.generated.css');
const upstream = await readFile(source, 'utf8');
const input = upstream.replace('@import "tailwindcss";',
  '@import "tailwindcss" source(none);\n@source "../";\n@source "../../harness-workspace";');
const result = await postcss([tailwind({ base: root, optimize: false })]).process(input, { from: source });
const sheet = result.root;
const originallyUnlayered = new WeakSet();
sheet.walkRules((rule) => {
  let parent = rule.parent;
  while (parent && !(parent.type === 'atrule' && parent.name === 'layer')) parent = parent.parent;
  if (!parent) originallyUnlayered.add(rule);
});

// Legacy application CSS is unlayered. Flatten these isolated layers so the
// original recipes keep their precedence within the workspace only.
sheet.walkAtRules('layer', (rule) => rule.nodes ? rule.replaceWith(...rule.nodes) : rule.remove());
sheet.walkRules((rule) => {
  let parent = rule.parent;
  while (parent) {
    // Nested selectors inherit their already-scoped ancestor. Keyframes aren't selectors.
    if (parent.type === 'rule' || (parent.type === 'atrule' && /keyframes$/i.test(parent.name))) return;
    parent = parent.parent;
  }
  if (rule.selector.includes('view-transition')) { rule.remove(); return; }
  const selectors = [];
  // Preserve upstream's unlayered recipes over its utilities (notably iOS
  // 16px inputs). Duplicate the scope class instead of changing their values.
  const scope = originallyUnlayered.has(rule) ? '.boardui-scope.boardui-scope' : '.boardui-scope';
  selectorParser((list) => list.each((selector) => {
    const value = selector.toString().trim();
    if (value === '.dark' || value === 'html.dark') {
      selectors.push('.dark ' + scope, scope + '.dark');
    } else if (/^(?:html|body|:root|:host)(?:$|[\s:.[>+~])/.test(value)) {
      selectors.push(value.replace(/^(?:html|body|:root|:host)/, scope));
    } else if (value.startsWith('.dark ')) {
      selectors.push('.dark ' + scope + ' ' + value.slice(6), scope + '.dark ' + value.slice(6));
    } else {
      selectors.push(scope + ' ' + value);
    }
  })).processSync(rule.selector);
  rule.selector = selectors.join(', ');
});
const keyframes = new Map();
sheet.walkAtRules((rule) => {
  if (/keyframes$/i.test(rule.name)) {
    keyframes.set(rule.params, 'libereal-bui-' + rule.params);
    rule.params = 'libereal-bui-' + rule.params;
  }
});
sheet.walkDecls((declaration) => {
  // The host uses an 18px html root. BoardUI was designed against 16px;
  // pin its declared lengths locally without changing the rest of the site.
  // Media-query rem units deliberately keep their browser initial-font basis.
  declaration.value = declaration.value.replace(/(-?(?:\d*\.)?\d+)rem\b/g, (_, amount) => Number(amount) * 16 + 'px');
  if (!/^(animation|animation-name|--animate-)/.test(declaration.prop)) return;
  for (const [oldName, newName] of keyframes) {
    declaration.value = declaration.value.replace(new RegExp('(?<![\\w-])' + oldName + '(?![\\w-])', 'g'), newName);
  }
});
// Tailwind's internal property registrations must not share mutable state with
// the site's separate Tailwind output. Their syntax/defaults stay unchanged.
let css = sheet.toString().replaceAll('--tw-', '--bui-tw-');
const font = await readFile(resolve(root, 'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'));
css = '/* Generated from pinned BoardUI source. Run npm run harness:styles; do not edit. */\n'
  + '@font-face{font-family:LiberealBoardInter;font-style:normal;font-weight:100 900;font-display:swap;src:url(data:font/woff2;base64,'
  + font.toString('base64') + ') format("woff2");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+2074,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;}\n'
  + css + '\n.boardui-scope{--font-inter:LiberealBoardInter;--font-mono-source:ui-monospace;font-family:var(--font-inter),"PingFang SC","Microsoft YaHei",system-ui,sans-serif;font-size:14px;line-height:1.428571;color:var(--color-text-primary);background:var(--color-background-full);box-sizing:border-box;}\n'
  + '.boardui-scope [data-boardui-portals] .z-100{z-index:var(--site-overlay-z,220);}\n'
  + '.boardui-scope [data-boardui-portals] .z-110{z-index:calc(var(--site-overlay-z,220) + 10);}\n'
  + '.boardui-scope [data-boardui-portals] .z-120{z-index:calc(var(--site-overlay-z,220) + 20);}\n'
  + '.boardui-scope .bui-table th[data-focus-visible],.boardui-scope .bui-table td[data-focus-visible]{outline:2px solid var(--color-border-focus-ring);outline-offset:-2px;}\n';
await writeFile(destination, css);
console.log('BoardUI scoped design system: ' + Buffer.byteLength(css) + ' bytes');
