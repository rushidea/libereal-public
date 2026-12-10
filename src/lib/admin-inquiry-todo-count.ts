import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { adminInquiryTodoWhere } from '@/lib/admin-inquiry-todo';

export function countAdminInquiryTodos(createdBefore?: Date, db: Prisma.TransactionClient = prisma) {
  return db.inquiry.count({ where: adminInquiryTodoWhere(createdBefore) });
}
