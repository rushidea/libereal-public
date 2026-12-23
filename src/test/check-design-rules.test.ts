// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../../scripts/check-design-rules.mjs', import.meta.url));
const fixtures: string[] = [];

function fixture() {
  const cwd = mkdtempSync(join(tmpdir(), 'libereal-design-rules-'));
  fixtures.push(cwd);
  const git = (...args: string[]) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd, stdio: 'pipe', encoding: 'utf8' });
  const write = (path: string, content: string) => {
    const file = join(cwd, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  };
  const run = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
  git('init', '-b', 'main');
  git('config', 'user.name', 'Synthetic Fixture');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'commit.gpgSign', 'false');
  return { cwd, git, write, run };
}

afterEach(() => {
  for (const path of fixtures.splice(0)) rmSync(path, { recursive: true, force: true });
});

describe('design:check changed source selection', () => {
  it('reports responsive utilities, native globals and price output with file and line', () => {
    const { write, run } = fixture();
    const path = 'src/app/products/[id]/Action Panel.tsx';
    write(path, [
      'const classes = "sm:font-semibold dark:text-gray-300 md:rounded-3xl";',
      'export function Panel({ amount }: { amount: number }) {',
      '  window.confirm("synthetic");',
      '  globalThis["alert"]("synthetic");',
      '  return <div className={classes}>{amount.toFixed(2)}</div>;',
      '}',
    ].join('\n'));
    const result = run(path);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${path}:1: sm:font-semibold`);
    expect(result.stderr).toContain(`${path}:1: dark:text-gray-300`);
    expect(result.stderr).toContain(`${path}:1: md:rounded-3xl`);
    expect(result.stderr).toContain(`${path}:3: native confirm()`);
    expect(result.stderr).toContain(`${path}:4: native alert()`);
    expect(result.stderr).toContain(`${path}:5: price output requires tabular-nums`);
  });

  it('skips comments, false class substrings, userland calls and inherited tabular price output', () => {
    const { write, run } = fixture();
    const path = 'src/components/ui/Approved.tsx';
    write(path, [
      '/* alert("synthetic"); font-bold rounded-2xl */',
      'import { alert } from "./synthetic";',
      'const confirm = () => true;',
      'const window = { confirm, alert };',
      'alert(); confirm(); window.confirm();',
      'const style = "tabular-nums text-[length:var(--type-body)]";',
      'const product = { price: 12 };',
      'export const Panel = () => <div className={style}><p>¥{product.price}</p>{[product].map((item) => <span>{item.price}</span>)}<span className="kit-font-bold" title="text-gray-400">alert()</span></div>;',
    ].join('\n'));
    write('src/app/admin/Excluded.tsx', 'export const Panel = () => <i className="font-bold">ignored</i>;');
    write('src/components/admin/Excluded.tsx', 'export const Panel = () => <i className="font-bold">ignored</i>;');
    write('src/app/api/Excluded.tsx', 'export const Panel = () => <i className="font-bold">ignored</i>;');
    write('src/test/Excluded.tsx', 'export const Panel = () => <i className="font-bold">ignored</i>;');
    const result = run(path, 'src/app/admin/Excluded.tsx', 'src/components/admin/Excluded.tsx', 'src/app/api/Excluded.tsx', 'src/test/Excluded.tsx');
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('1 files checked');
  });

  it('reads staged bytes only, including renamed and bracket paths, and skips deleted files', () => {
    const { cwd, git, write, run } = fixture();
    const previous = 'src/app/account/Previous.tsx';
    const deleted = 'src/app/account/Deleted.tsx';
    const renamed = 'src/app/account/[id] A.tsx';
    const staged = 'src/app/account/[id] New.tsx';
    write(previous, 'export const bad = () => <b className="rounded-2xl" />;');
    write(deleted, 'export const bad = () => <b className="font-bold" />;');
    git('add', '--all');
    git('commit', '-m', 'fixture baseline');
    renameSync(join(cwd, previous), join(cwd, renamed));
    unlinkSync(join(cwd, deleted));
    write(staged, 'export const bad = () => <b className="font-bold" />;');
    git('add', '--all');
    write(staged, 'export const correct = () => <span />;');
    write('src/app/account/Untracked.tsx', 'export const bad = () => <b className="font-bold" />;');
    const result = run('--staged');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${renamed}:1: rounded-2xl`);
    expect(result.stderr).toContain(`${staged}:1: font-bold`);
    expect(result.stderr).not.toMatch(/Previous|Deleted|Untracked/);
  });

  it('finds only paths changed from the merge-base and includes unstaged and untracked source', () => {
    const { git, write, run } = fixture();
    const untouched = 'src/app/(home)/Legacy.tsx';
    const changed = 'src/components/Changed.tsx';
    write(untouched, 'export const bad = () => <b className="font-bold" />;');
    write(changed, 'export const prior = () => <span />;');
    git('add', '--all');
    git('commit', '-m', 'fixture shared baseline');
    git('switch', '-c', 'candidate');
    write('src/components/Committed.tsx', 'export const bad = () => <span className="text-gray-300" />;');
    git('add', '--all');
    git('commit', '-m', 'fixture candidate');
    git('switch', 'main');
    write('src/components/Remote.tsx', 'export const bad = () => <span className="text-gray-400" />;');
    git('add', '--all');
    git('commit', '-m', 'fixture remote');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('switch', 'candidate');

    write(changed, 'export const bad = () => <span className={clsx("fine", ready && "hover:font-semibold")} />;');
    write('src/components/With\nNewline.tsx', 'export const bad = () => <span>¥{12}</span>;');
    const result = run('--base', 'origin/main');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Committed.tsx:1: text-gray-300');
    expect(result.stderr).toContain('Changed.tsx:1: hover:font-semibold');
    expect(result.stderr).toContain('With\\nNewline.tsx:1: price output');
    expect(result.stderr).not.toMatch(/Legacy|Remote/);
  });

  it('checks the public mail landing and sees literal utility concatenation', () => {
    const { write, run } = fixture();
    const path = 'src/app/mail/page.tsx';
    write(path, 'export const Page = () => <p className={"font-" + "bold"}>样例</p>;');
    const result = run(path);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${path}:1: font-bold`);
  });

  it('sees referenced static class properties and yuan-from-cents output', () => {
    const { write, run } = fixture();
    const path = 'src/app/account/points/page.tsx';
    write(path, [
      'const classes = { active: "font-bold", plain: "tabular-nums" };',
      'export const Page = () => <><b className={classes.active}>{formatYuanFromCents(500)}</b><p className={classes["plain"]}>{formatYuanFromCents(500)}</p></>;',
    ].join('\n'));
    const result = run(path);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${path}:1: font-bold`);
    expect(result.stderr.match(/price output requires tabular-nums/g)).toHaveLength(1);
  });

  it('accepts tabular coverage on both branches and checks currency-formatting options', () => {
    const { write, run } = fixture();
    const path = 'src/components/Currency.tsx';
    write(path, 'export const Price = () => <p className={large ? "text-meta tabular-nums" : "tabular-nums"}>{formatCurrency(5)}</p>;');
    expect(run(path).status).toBe(0);
    write(path, 'export const Price = () => <p>{num.toLocaleString("en-GB", { style: "currency", currency: "GBP" })}</p>;');
    const result = run(path);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('price output requires tabular-nums');
  });

  it('rejects wrong arguments and cannot treat conditional or scoped tabular classes as inherited', () => {
    const { write, run } = fixture();
    const path = 'src/components/Conditional.tsx';
    write(path, 'export const Price = () => <p className={large ? "tabular-nums" : "md:tabular-nums"}>{formatCurrency(5)}</p>;');
    const result = run(path);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('price output requires tabular-nums');
    const misuse = run();
    expect(misuse.status).toBe(2);
    expect(misuse.stderr).toContain('Usage:');
  });

  it('catches Stitch export traps: oversized type, italic/serif, inventory-count copy, inline style, and Google Fonts link', () => {
    const { write, run } = fixture();
    const badPath = 'src/components/StitchExportTrap.tsx';
    write(badPath, [
      'export function StitchExportTrap({ count }: { count: number }) {',
      '  return (',
      '    <div>',
      '      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Aptos:wght@400;500&display=swap" />',
      '      <style>{".icon { line-height: 1 }"}</style>',
      '      <h1 className="lg:text-5xl font-serif italic">科研特惠</h1>',
      '      <p>{`当前显示 ${count} 项活动`}</p>',
      '      <button type="button">{`查看全部 ${count} 款`}</button>',
      '    </div>',
      '  );',
      '}',
    ].join('\n'));
    const badResult = run(badPath);
    expect(badResult.status).toBe(1);
    expect(badResult.stderr).toContain('external font <link>');
    expect(badResult.stderr).toContain('inline <style>');
    expect(badResult.stderr).toContain('lg:text-5xl');
    expect(badResult.stderr).toContain('font-serif');
    expect(badResult.stderr).toContain('italic');
    expect(badResult.stderr.match(/inventory-count copy/g)).toHaveLength(2);

    const cleanPath = 'src/components/CleanCheckoutSummary.tsx';
    write(cleanPath, [
      'export function CleanCheckoutSummary({ count }: { count: number }) {',
      '  return <summary className="tabular-nums text-[length:var(--type-meta)]">查看 {count} 项活动优惠</summary>;',
      '}',
    ].join('\n'));
    const cleanResult = run(cleanPath);
    expect(cleanResult.status, cleanResult.stderr).toBe(0);
  });
});
