import { NextRequest, NextResponse } from 'next/server';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeAuditLog } from '@/lib/audit';
import { requireAdmin } from '@/lib/session';

const ARTICLE_FILE_PATTERN = /^\d{3,}-[a-z0-9-]+\.md$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function getArticlesDir(): string {
  return join(process.cwd(), 'content', 'wechat');
}

function hasUnsafeFrontMatterChars(value: string): boolean {
  return /["'\r\n\0]/.test(value);
}

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function isValidHttpsUrl(value: string): boolean {
  if (value.length > 500) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function parseFrontMatter(raw: string): { data: Record<string, string>; body: string; raw: string } | null {
  const normalized = raw.replace(/^\uFEFF/, '');
  if (!normalized.startsWith('---')) return null;
  const end = normalized.indexOf('\n---', 3);
  if (end === -1) return null;

  const block = normalized.slice(3, end);
  const bodyStart = normalized.indexOf('\n', end + 1);
  const body = bodyStart === -1 ? '' : normalized.slice(bodyStart + 1);

  const data: Record<string, string> = {};
  for (const line of block.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const colon = trimmed.indexOf(':');
    if (colon === -1) continue;
    const key = trimmed.slice(0, colon).trim();
    let value = trimmed.slice(colon + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (key) data[key] = value;
  }
  return { data, body, raw: normalized };
}

function listArticles() {
  const articlesDir = getArticlesDir();
  if (!existsSync(articlesDir)) return [];
  const files = readdirSync(articlesDir).filter((f) => ARTICLE_FILE_PATTERN.test(f));
  return files
    .map((fileName) => {
      const slug = fileName.replace(/\.md$/, '');
      const raw = readFileSync(join(articlesDir, fileName), 'utf8');
      const parsed = parseFrontMatter(raw);
      if (!parsed) return null;
      return {
        slug,
        title: parsed.data.title ?? '',
        date: parsed.data.date ?? '',
        publishedDate: parsed.data.publishedDate ?? '',
        cover: parsed.data.cover ?? '',
        issue: parsed.data.issue ?? '',
        wechatUrl: parsed.data.wechatUrl ?? '',
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
}

function updateFrontMatterField(raw: string, key: string, value: string): string {
  const normalized = raw.replace(/^\uFEFF/, '');
  if (!normalized.startsWith('---')) return raw;
  const end = normalized.indexOf('\n---', 3);
  if (end === -1) return raw;

  const beforeBlock = normalized.slice(0, 3);
  const block = normalized.slice(3, end);
  const afterBlock = normalized.slice(end);
  const lines = block.split('\n');

  let found = false;
  const updatedLines = lines.map((line) => {
    const trimmed = line.trim();
    const colon = trimmed.indexOf(':');
    if (colon === -1) return line;
    const k = trimmed.slice(0, colon).trim();
    if (k !== key) return line;
    found = true;
    const indent = line.slice(0, line.length - line.trimStart().length);
    return `${indent}${key}: "${value}"`;
  });

  if (!found) {
    const lastNonEmpty = [...updatedLines].reverse().findIndex((l) => l.trim() !== '');
    const insertIdx = lastNonEmpty === -1 ? updatedLines.length : updatedLines.length - lastNonEmpty;
    updatedLines.splice(insertIdx, 0, `${key}: "${value}"`);
  }

  return beforeBlock + updatedLines.join('\n') + afterBlock;
}

export async function GET(_request: NextRequest) {
  const admin = await requireAdmin('content.read');
  if (admin instanceof NextResponse) return admin;

  try {
    const articles = listArticles().sort((a, b) =>
      (b.publishedDate || b.date).localeCompare(a.publishedDate || a.date),
    );
    return NextResponse.json({ articles });
  } catch (e) {
    console.error('[wechat-articles admin] list error:', e);
    return NextResponse.json({ error: '读取文章列表失败' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const admin = await requireAdmin('content.write');
  if (admin instanceof NextResponse) return admin;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: '请求内容格式不正确' }, { status: 400 });
  }
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return NextResponse.json({ error: '请求体必须为 JSON 对象' }, { status: 400 });
  }

  const body = rawBody as Record<string, unknown>;
  const slug = typeof body.slug === 'string' ? body.slug.trim() : '';
  if (!slug || !ARTICLE_FILE_PATTERN.test(`${slug}.md`)) {
    return NextResponse.json({ error: '无效的文章 slug' }, { status: 400 });
  }

  const hasDate = 'date' in body && body.date !== undefined;
  const hasPublishedDate = 'publishedDate' in body && body.publishedDate !== undefined;
  const hasWechatUrl = 'wechatUrl' in body && body.wechatUrl !== undefined;
  if (!hasDate && !hasPublishedDate && !hasWechatUrl) {
    return NextResponse.json({ error: '无有效更新字段' }, { status: 400 });
  }

  let nextDate: string | undefined;
  if (hasDate) {
    if (typeof body.date !== 'string' || !isValidIsoDate(body.date.trim())) {
      return NextResponse.json({ error: '排期日期必须为 YYYY-MM-DD 格式' }, { status: 400 });
    }
    nextDate = body.date.trim();
  }

  let nextPublishedDate: string | undefined;
  if (hasPublishedDate) {
    if (typeof body.publishedDate !== 'string') {
      return NextResponse.json({ error: '发表日期格式不正确' }, { status: 400 });
    }
    const trimmed = body.publishedDate.trim();
    if (trimmed && !isValidIsoDate(trimmed)) {
      return NextResponse.json({ error: '发表日期必须为 YYYY-MM-DD 格式' }, { status: 400 });
    }
    nextPublishedDate = trimmed;
  }

  let nextWechatUrl: string | undefined;
  if (hasWechatUrl) {
    if (typeof body.wechatUrl !== 'string') {
      return NextResponse.json({ error: '文章链接格式不正确' }, { status: 400 });
    }
    const trimmed = body.wechatUrl.trim();
    if (hasUnsafeFrontMatterChars(trimmed)) {
      return NextResponse.json({ error: '链接包含非法字符（不支持引号或换行）' }, { status: 400 });
    }
    if (trimmed && !isValidHttpsUrl(trimmed)) {
      return NextResponse.json({ error: '服务号链接仅支持 https:// 地址且不超过 500 字符' }, { status: 400 });
    }
    nextWechatUrl = trimmed;
  }

  try {
    const filePath = join(getArticlesDir(), `${slug}.md`);
    let raw: string;
    try {
      raw = readFileSync(filePath, 'utf8');
    } catch {
      return NextResponse.json({ error: '文章文件不存在' }, { status: 404 });
    }

    const beforeParsed = parseFrontMatter(raw);
    let updated = raw;
    if (nextDate !== undefined) {
      updated = updateFrontMatterField(updated, 'date', nextDate);
    }
    if (nextPublishedDate !== undefined) {
      updated = updateFrontMatterField(updated, 'publishedDate', nextPublishedDate);
    }
    if (nextWechatUrl !== undefined) {
      updated = updateFrontMatterField(updated, 'wechatUrl', nextWechatUrl);
    }

    writeFileSync(filePath, updated, 'utf8');

    await writeAuditLog({
      actorId: admin.id,
      actorEmail: admin.email,
      action: 'wechat_article.update',
      resource: 'content',
      targetType: 'WechatArticle',
      targetId: slug,
      before: {
        date: beforeParsed?.data.date ?? '',
        publishedDate: beforeParsed?.data.publishedDate ?? '',
        wechatUrl: beforeParsed?.data.wechatUrl ?? '',
      },
      after: {
        ...(nextDate !== undefined ? { date: nextDate } : {}),
        ...(nextPublishedDate !== undefined ? { publishedDate: nextPublishedDate } : {}),
        ...(nextWechatUrl !== undefined ? { wechatUrl: nextWechatUrl } : {}),
      },
    });

    return NextResponse.json({
      success: true,
      slug,
      article: {
        slug,
        date: nextDate ?? beforeParsed?.data.date ?? '',
        publishedDate: nextPublishedDate ?? beforeParsed?.data.publishedDate ?? '',
        wechatUrl: nextWechatUrl ?? beforeParsed?.data.wechatUrl ?? '',
      },
    });
  } catch (e) {
    console.error('[wechat-articles admin] patch error:', e);
    return NextResponse.json({ error: '更新文章失败' }, { status: 500 });
  }
}
