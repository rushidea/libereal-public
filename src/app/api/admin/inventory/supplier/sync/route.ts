import type { NextRequest } from 'next/server';
import { write } from '../../handlers';

export function POST(req: NextRequest) {
  return write(req, 'sync');
}
