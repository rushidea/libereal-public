import type { NextRequest } from 'next/server';
import { read, write } from '../handlers';

export function GET(req: NextRequest) {
  return read(req, 'supplier');
}

export function PATCH(req: NextRequest) {
  return write(req, 'supplier');
}
