import type { NextRequest } from 'next/server';
import { read, write } from './handlers';

export function GET(req: NextRequest) {
  return read(req, 'own');
}

export function PATCH(req: NextRequest) {
  return write(req, 'adjust');
}

export function POST(req: NextRequest) {
  return write(req, 'receipt');
}
