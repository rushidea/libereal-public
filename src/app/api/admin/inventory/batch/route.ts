import type { NextRequest } from 'next/server';
import { write } from '../handlers';

export function PATCH(req: NextRequest) {
  return write(req, 'batch');
}

export function POST(req: NextRequest) {
  return write(req, 'receipt');
}
