import type { NextRequest } from 'next/server';
import { read } from '../handlers';

export function GET(req: NextRequest) {
  return read(req, 'transactions');
}
