import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import {
  DEFAULT_CALCULATOR_ORDER,
  clampCalculatorScrollY,
  createDefaultCalculatorPreferences,
  isCalculatorGroupId,
  isCalculatorType,
  normalizeCalculatorOrder,
  sanitizeCalculatorPreferences,
  type CalculatorPreferences,
} from '@/lib/calculator-preferences';

const CALCULATOR_PREFS_KEY_PREFIX = 'user-calc-prefs:';
const PERMANENT_ENTRY_EXPIRY = new Date('2099-12-31T23:59:59.000Z');

function preferencesKey(userId: string): string {
  return `${CALCULATOR_PREFS_KEY_PREFIX}${userId}`;
}

function parseStoredPreferences(raw: string | null | undefined): CalculatorPreferences {
  if (!raw) return createDefaultCalculatorPreferences();
  try {
    return sanitizeCalculatorPreferences(JSON.parse(raw) as unknown);
  } catch {
    return createDefaultCalculatorPreferences();
  }
}

export async function GET() {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const row = await prisma.transientEntry.findUnique({
      where: { key: preferencesKey(userId) },
      select: { value: true },
    });

    return NextResponse.json({
      preferences: parseStoredPreferences(row?.value),
      hasSaved: Boolean(row),
    });
  } catch (error) {
    console.error('[GET /api/user/calculator-preferences] error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let parsedBody: unknown;
    try {
      parsedBody = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
      return NextResponse.json({ error: 'Request body must be a JSON object' }, { status: 400 });
    }

    const body = parsedBody as Record<string, unknown>;
    const key = preferencesKey(userId);
    const existingRow = await prisma.transientEntry.findUnique({
      where: { key },
      select: { value: true },
    });
    const current = parseStoredPreferences(existingRow?.value);

    const nextOrder =
      body.resetOrder === true
        ? [...DEFAULT_CALCULATOR_ORDER]
        : 'order' in body
          ? normalizeCalculatorOrder(body.order)
          : current.order;

    let nextLastUsed = current.lastUsed;
    if ('lastUsed' in body) {
      nextLastUsed = body.lastUsed === null ? null : isCalculatorType(body.lastUsed) ? body.lastUsed : current.lastUsed;
    }

    let nextLastGroup = current.lastGroup;
    if ('lastGroup' in body && isCalculatorGroupId(body.lastGroup)) {
      nextLastGroup = body.lastGroup;
    }

    let nextLastScrollY = current.lastScrollY;
    if ('lastScrollY' in body) {
      nextLastScrollY = body.lastScrollY === null ? null : clampCalculatorScrollY(body.lastScrollY);
    }

    const preferences: CalculatorPreferences = {
      order: nextOrder,
      lastUsed: nextLastUsed,
      lastGroup: nextLastGroup,
      lastScrollY: nextLastScrollY,
      updatedAt: new Date().toISOString(),
    };

    await prisma.transientEntry.upsert({
      where: { key },
      create: {
        key,
        value: JSON.stringify(preferences),
        expiresAt: PERMANENT_ENTRY_EXPIRY,
      },
      update: {
        value: JSON.stringify(preferences),
        expiresAt: PERMANENT_ENTRY_EXPIRY,
      },
    });

    return NextResponse.json({ preferences });
  } catch (error) {
    console.error('[PUT /api/user/calculator-preferences] error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
