import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

const usage = 'Usage: npm run design:check -- <paths...> | --staged | --base <ref>';

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

function sourcePaths(root, cwd, args) {
  const nulPaths = (output) => output.split('\0').filter(Boolean);
  if (args[0] === '--staged' && args.length === 1) {
    return { staged: true, paths: nulPaths(git(root, 'diff', '--cached', '--name-only', '--diff-filter=ACMRT', '-z', '--')) };
  }
  if (args[0] === '--base' && args.length === 2) {
    const ref = git(root, 'rev-parse', '--verify', '--end-of-options', `${args[1]}^{commit}`).trim();
    const base = git(root, 'merge-base', 'HEAD', ref).trim();
    return {
      staged: false,
      paths: [
        ...nulPaths(git(root, 'diff', '--name-only', '--diff-filter=ACMRT', '-z', base, '--')),
        ...nulPaths(git(root, 'ls-files', '--others', '--exclude-standard', '-z', '--')),
      ],
    };
  }

  const paths = args[0] === '--' ? args.slice(1) : args;
  if (!paths.length || (args[0] !== '--' && paths.some((path) => path.startsWith('-')))) {
    throw new Error(usage);
  }
  return {
    staged: false,
    paths: paths.map((name) => relative(root, isAbsolute(name) ? name : resolve(cwd, name)).split(sep).join('/')),
  };
}

function inDesignScope(path) {
  if (!/^src\/(app|components)\/[\s\S]+\.[jt]sx?$/.test(path) || /\.d\.[jt]s$/.test(path)) return false;
  const [, , ...rest] = path.split('/');
  return !rest.some((segment) => /^(?:\((?:admin|api|dev|internal)\)|admin|api|dev|internal|sitemaps|harness-workspace|__tests__)$/i.test(segment)) &&
    !/^(?:Admin[A-Z]|.+\.(?:test|spec)\.)/.test(rest.at(-1));
}

function loadSources(root, selection) {
  const sources = new Map();
  for (const path of new Set(selection.paths.filter(inDesignScope))) {
    const absolute = resolve(root, path);
    if (selection.staged) {
      const entry = git(root, 'ls-files', '--stage', '-z', '--', `:(literal)${path}`);
      if (!/^100[67]\d{2} [0-9a-f]+ 0\t/.test(entry)) continue;
      sources.set(absolute, git(root, 'show', `:${path}`));
    } else {
      try {
        if (!lstatSync(absolute).isFile()) continue;
        // Avoid following a directory symlink for an explicit path.
        for (let parent = resolve(absolute, '..'); parent !== root; parent = resolve(parent, '..')) {
          if (!lstatSync(parent).isDirectory()) throw Object.assign(new Error('not a directory'), { code: 'ENOTDIR' });
        }
        sources.set(absolute, readFileSync(absolute, 'utf8'));
      } catch (error) {
        if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') throw error;
      }
    }
  }
  return sources;
}

function unwrap(node) {
  while (node && (ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node) ||
    ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isTypeAssertionExpression(node))) {
    node = node.expression;
  }
  return node;
}

function stringNode(node) {
  return node && (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node));
}

function propertyName(input) {
  const node = unwrap(input);
  if (!node) return '';
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && stringNode(node.argumentExpression)) return node.argumentExpression.text;
  return '';
}

function tsSourceProgram(sources) {
  const options = {
    allowJs: true, noResolve: true, jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext,
    moduleDetection: ts.ModuleDetectionKind.Force,
  };
  const host = ts.createCompilerHost(options);
  const originalRead = host.readFile;
  host.readFile = (path) => sources.get(path) ?? originalRead(path);
  return ts.createProgram([...sources.keys()], options, host);
}

function localInitializer(node, checker) {
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    const name = propertyName(node);
    const receiver = unwrap(node.expression);
    if (!name || !receiver) return undefined;
    const object = ts.isObjectLiteralExpression(receiver) ? receiver : unwrap(localInitializer(receiver, checker));
    if (!object || !ts.isObjectLiteralExpression(object)) return undefined;
    for (const item of [...object.properties].reverse()) {
      if (ts.isSpreadAssignment(item)) return undefined;
      const computed = ts.isComputedPropertyName(item.name);
      const key = computed ? unwrap(item.name.expression) : item.name;
      if (!key || (!ts.isStringLiteral(key) && !ts.isNumericLiteral(key) && (computed || !ts.isIdentifier(key)))) return undefined;
      if (key.text === name) return ts.isPropertyAssignment(item) ? item.initializer : undefined;
    }
    return undefined;
  }
  if (!ts.isIdentifier(node)) return undefined;
  const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
  if (!declaration || declaration.getSourceFile() !== node.getSourceFile() ||
    !ts.isVariableDeclaration(declaration) || !ts.isVariableDeclarationList(declaration.parent) ||
    !(declaration.parent.flags & ts.NodeFlags.Const)) return undefined;
  return declaration.initializer;
}

const classWrappers = /^(?:cn|cx|clsx|classNames|twMerge|twJoin)$/;
const classToken = /\S+/g;

function inspectClasses(expression, checker, report, trail = new Set()) {
  const node = unwrap(expression);
  if (!node || trail.has(node)) return false;
  const inspect = (child) => inspectClasses(child, checker, report, trail);
  const tokens = (text, position, fixedPosition = false) => {
    let tabular = false;
    for (const match of text.matchAll(classToken)) {
      const token = match[0];
      const utility = token.slice(token.lastIndexOf(':') + 1).replace(/^!|!$/g, '');
      report(utility, token, position + (fixedPosition ? 0 : match.index));
      if (/^!?tabular-nums!?$/.test(token)) tabular = true;
    }
    return tabular;
  };

  if (stringNode(node)) return tokens(node.text, node.getStart() + 1);
  if (ts.isTemplateExpression(node)) {
    const resolved = node.templateSpans.map((span) => unwrap(span.expression));
    if (resolved.every(stringNode)) {
      const joined = node.templateSpans.reduce((text, span, index) => text + resolved[index].text + span.literal.text, node.head.text);
      return tokens(joined, node.getStart(), true);
    }
    let tabular = inspect(node.head);
    for (const span of node.templateSpans) {
      const dynamic = inspect(span.expression);
      const literal = inspect(span.literal);
      tabular = tabular || dynamic || literal;
    }
    return tabular;
  }
  if (ts.isConditionalExpression(node)) {
    const whenTrue = inspect(node.whenTrue);
    const whenFalse = inspect(node.whenFalse);
    return whenTrue && whenFalse;
  }
  if (ts.isBinaryExpression(node)) {
    switch (node.operatorToken.kind) {
      case ts.SyntaxKind.PlusToken: {
        const left = unwrap(node.left);
        const right = unwrap(node.right);
        if (stringNode(left) && stringNode(right)) {
          return tokens(left.text + right.text, node.getStart(), true);
        }
        // Adjacent expressions can complete partial utilities.
        inspect(left);
        inspect(right);
        return false;
      }
      case ts.SyntaxKind.AmpersandAmpersandToken:
        inspect(node.right);
        return false;
      case ts.SyntaxKind.BarBarToken:
      case ts.SyntaxKind.QuestionQuestionToken: {
        const left = inspect(node.left);
        const right = inspect(node.right);
        return left && right;
      }
      default:
        return false;
    }
  }
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(inspect).some(Boolean);
  if (ts.isObjectLiteralExpression(node)) {
    return node.properties.map((item) => {
      if (!ts.isPropertyAssignment(item)) return false;
      const key = ts.isComputedPropertyName(item.name) ? item.name.expression : item.name;
      const tabular = ts.isIdentifier(key)
        ? tokens(key.text, key.getStart(), true)
        : inspect(key);
      return tabular && item.initializer.kind === ts.SyntaxKind.TrueKeyword;
    }).some(Boolean);
  }
  if (ts.isCallExpression(node) && classWrappers.test(propertyName(node.expression))) {
    return node.arguments.map(inspect).some(Boolean);
  }
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'join') {
    const target = unwrap(node.expression.expression);
    const separator = node.arguments[0];
    const separated = stringNode(separator) && /^\s+$/.test(separator.text);
    if (ts.isCallExpression(target) && ts.isPropertyAccessExpression(target.expression) && target.expression.name.text === 'filter') {
      const boolean = target.arguments.length === 1 && propertyName(target.arguments[0]) === 'Boolean';
      return inspect(target.expression.expression) && separated && boolean;
    }
    return inspect(target) && separated;
  }

  const initializer = localInitializer(node, checker);
  if (!initializer) return false;
  return inspectClasses(initializer, checker, report, new Set([...trail, node]));
}

function globalsSymbol(node, checker) {
  const declarations = checker.getSymbolAtLocation(node)?.declarations;
  return !declarations?.length || declarations.every((item) => item.getSourceFile().hasNoDefaultLib);
}

function nativeCall(call, checker) {
  const target = unwrap(call.expression);
  const name = propertyName(target);
  if (name !== 'confirm' && name !== 'alert') return '';
  if (ts.isIdentifier(target)) return globalsSymbol(target, checker) ? name : '';
  if (!ts.isPropertyAccessExpression(target) && !ts.isElementAccessExpression(target)) return '';
  const receiver = unwrap(target.expression);
  if (ts.isIdentifier(receiver) && /^(?:window|self|globalThis)$/.test(receiver.text) && globalsSymbol(receiver, checker)) return name;
  if (ts.isPropertyAccessExpression(receiver) && receiver.name.text === 'defaultView' &&
    ts.isIdentifier(receiver.expression) && receiver.expression.text === 'document' && globalsSymbol(receiver.expression, checker)) return name;
  return '';
}

const currency = /[¥￥$€£]/;
const currencyNumber = /(?:[¥￥$€£]\s*[+-]?\d|\d\s*(?:元|[¥￥€£]))/;
const moneyName = /(?:^|_|[a-z])(?:[Pp]rices?|[Cc]urrency|[Mm]oney|[Aa]mounts?|[Ss]ubtotal|[Ff]ee|[Ss]avedCents|[Tt]otalCents)(?:Cents|Text|Label|Display|Amount|Value|$)/;
const moneyCall = /^(?:format|display|render|get)(?:[a-z\d]*)(?:price|currency|money|yuan|cents)(?:[a-z\d]*)$/i;

function currencyOptions(input) {
  const options = unwrap(input);
  return Boolean(options && ts.isObjectLiteralExpression(options) && options.properties.some((property) =>
    ts.isPropertyAssignment(property) && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
    property.name.text === 'style' && stringNode(property.initializer) && property.initializer.text === 'currency'));
}

function currencyFormatter(expression, checker, visited) {
  const node = unwrap(expression);
  if (!node || visited.has(node)) return false;
  visited.add(node);
  if ((ts.isNewExpression(node) || ts.isCallExpression(node)) && propertyName(node.expression) === 'NumberFormat') {
    return currencyOptions(node.arguments?.[1]);
  }
  return currencyFormatter(localInitializer(node, checker), checker, visited);
}

function isPrice(expression, checker, visited = new Set()) {
  const node = unwrap(expression);
  if (!node || visited.has(node)) return false;
  visited.add(node);
  if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    return moneyName.test(propertyName(node)) || isPrice(localInitializer(node, checker), checker, visited);
  }
  if (ts.isStringLiteralLike(node)) return currencyNumber.test(node.text);
  if (ts.isTemplateExpression(node)) {
    return currency.test(node.head.text) || node.templateSpans.some((span) => currencyNumber.test(span.literal.text) || isPrice(span.expression, checker, visited));
  }
  if (ts.isConditionalExpression(node)) return isPrice(node.whenTrue, checker, visited) || isPrice(node.whenFalse, checker, visited);
  if (ts.isBinaryExpression(node)) {
    return (node.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken && isPrice(node.left, checker, visited)) ||
      isPrice(node.right, checker, visited);
  }
  if (ts.isCallExpression(node)) {
    const fn = unwrap(node.expression);
    if (moneyCall.test(propertyName(fn))) return true;
    if (ts.isPropertyAccessExpression(fn)) {
      if (fn.name.text === 'format' && currencyFormatter(fn.expression, checker, new Set())) return true;
      if (fn.name.text === 'toLocaleString' && currencyOptions(node.arguments[1])) return true;
      if (/^(?:format|toFixed|toLocaleString|toString)$/.test(fn.name.text) && isPrice(fn.expression, checker, visited)) return true;
    }
    if (ts.isIdentifier(fn) && /^(?:Number|String)$/.test(fn.text)) {
      return node.arguments.some((arg) => isPrice(arg, checker, visited));
    }
  }
  return false;
}

const banned = [
  [/^font-(?:semibold|bold)$/, 'use a regular or medium font weight'],
  [/^font-serif$/, 'use the unified sans-serif or monospace font family'],
  [/^italic$/, 'keep storefront text upright (no italic)'],
  [/^text-(?:4xl|5xl|6xl|7xl|8xl|9xl)$/, 'use the editorial type scale tokens'],
  [/^text-gray-(?:300|400)(?:\/\S+)?$/, 'use a semantic text color'],
  [/^rounded(?:-[trblse]{1,2})?-(?:2xl|3xl)$/, 'use the approved border radius'],
];

const inventoryCountCopy = /(?:当前显示\s*(?:\d|\$\{)|查看全部\s*(?:\d|\$\{)[^\n]{0,24}[项款篇个条]|共\s*\d+\s*[项款篇个]\s*(?:生效)?(?:活动|商品|指南|工具|方案|品牌|问题))/;
const externalFontHref = /fonts\.(?:googleapis|gstatic)\.com/i;

function inspectFile(source, checker) {
  const diagnostics = new Map();
  const report = (position, message) => {
    const { line } = source.getLineAndCharacterOfPosition(position);
    diagnostics.set(`${line + 1}: ${message}`, line + 1);
  };

  function hasTabular(opening) {
    let tabular = false;
    if (opening) {
      for (const attr of opening.attributes.properties) {
        if (!ts.isJsxAttribute(attr) || !/^(?:className|class)$/.test(attr.name.getText()) || !attr.initializer) continue;
        const expression = ts.isJsxExpression(attr.initializer) ? attr.initializer.expression : attr.initializer;
        const attributeTabular = inspectClasses(expression, checker, (utility, token, offset) => {
          for (const [pattern, message] of banned) {
            if (pattern.test(utility)) report(offset, `${token}: ${message}`);
          }
        });
        tabular = tabular || attributeTabular;
      }
    }
    return tabular;
  }

  function checkAttributes(opening) {
    if (!opening) return;
    const tagName = opening.tagName.getText();
    if (tagName === 'style') {
      report(opening.getStart(), 'inline <style>: move styles to CSS tokens/utilities to preserve strict CSP');
    }
    if (tagName === 'link') {
      for (const attr of opening.attributes.properties) {
        if (!ts.isJsxAttribute(attr) || attr.name.getText() !== 'href' || !attr.initializer) continue;
        const value = ts.isJsxExpression(attr.initializer) ? unwrap(attr.initializer.expression) : attr.initializer;
        if (stringNode(value) && externalFontHref.test(value.text)) {
          report(attr.getStart(), 'external font <link>: use local/system --brand-font-family tokens');
        }
      }
    }
  }

  function checkCopyNode(child) {
    if (ts.isJsxText(child) && inventoryCountCopy.test(child.text)) {
      report(child.getStart(), 'inventory-count copy: omit section/filter count bragging on storefront surfaces');
    }
    if (ts.isJsxExpression(child) && child.expression) {
      const expr = unwrap(child.expression);
      if (stringNode(expr) && inventoryCountCopy.test(expr.text)) {
        report(expr.getStart(), 'inventory-count copy: omit section/filter count bragging on storefront surfaces');
      } else if (ts.isTemplateExpression(expr)) {
        const sample = expr.templateSpans.reduce(
          (acc, span) => `${acc}\${x}${span.literal.text}`,
          expr.head.text,
        );
        if (inventoryCountCopy.test(sample)) {
          report(expr.getStart(), 'inventory-count copy: omit section/filter count bragging on storefront surfaces');
        }
      }
    }
  }

  function visit(node, inherited = false) {
    if (ts.isCallExpression(node)) {
      const native = nativeCall(node, checker);
      if (native) report(node.getStart(), `native ${native}(): use the shared dialog or toast`);
    }

    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      if (ts.isJsxElement(node)) checkAttributes(node.openingElement);
      const tabular = ts.isJsxElement(node) ? hasTabular(node.openingElement) : false;
      const hasNumbers = inherited || tabular;
      const textChildren = node.children.filter(ts.isJsxText);
      const currencyMarker = textChildren.some((child) => currency.test(child.text)) &&
        node.children.some((child) => ts.isJsxExpression(child) && child.expression);
      if (!hasNumbers && currencyMarker) report(textChildren.find((child) => currency.test(child.text)).getStart(), 'price output requires tabular-nums on this element or an ancestor');

      for (const child of node.children) {
        checkCopyNode(child);
        if (!hasNumbers && !currencyMarker &&
          ((ts.isJsxExpression(child) && isPrice(child.expression, checker)) || (ts.isJsxText(child) && currencyNumber.test(child.text)))) {
          report(child.getStart(), 'price output requires tabular-nums on this element or an ancestor');
        }
        visit(child, hasNumbers);
      }
      if (ts.isJsxElement(node)) visit(node.openingElement.attributes, false);
      return;
    }
    if (ts.isJsxSelfClosingElement(node)) {
      checkAttributes(node);
      hasTabular(node);
    }
    ts.forEachChild(node, (child) => visit(child, inherited));
  }
  visit(source);
  return [...diagnostics].sort((first, second) => first[1] - second[1]).map(([diagnostic]) => diagnostic);
}

try {
  const cwd = process.cwd();
  const root = git(cwd, 'rev-parse', '--show-toplevel').trimEnd();
  const sources = loadSources(root, sourcePaths(root, cwd, process.argv.slice(2)));
  if (sources.size) {
    const program = tsSourceProgram(sources);
    const checker = program.getTypeChecker();
    for (const path of [...sources.keys()].sort()) {
      const source = program.getSourceFile(path);
      for (const diagnostic of inspectFile(source, checker)) {
        const displayPath = relative(root, path).replace(/[\r\n\t]/g, (character) => JSON.stringify(character).slice(1, -1));
        console.error(`${displayPath}:${diagnostic}`);
        process.exitCode = 1;
      }
    }
  }
  if (!process.exitCode) console.log(`Design rules passed (${sources.size} files checked).`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 2;
}
