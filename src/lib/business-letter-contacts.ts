import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { writeAuditLog } from '@/lib/audit';
import { getAdminPermissions } from '@/lib/admin-user-permissions';
import { LetterError, boundedText, letterHash, mailAddress } from '@/lib/business-letter-render';

type Db = Prisma.TransactionClient | typeof prisma;
type Actor = { id: string; email: string };
export type LetterContactData = {
  supplierId?: string | null;
  companyName: string; contactName: string; salutation: string; email: string;
  phone: string; qq: string; brandIds: string[]; notes: string; sourceReference: string; enabled: boolean;
};
export type LetterContact = LetterContactData & {
  id: string; supplierId: string | null; revision: number; updatedAt: string; brands: { id: string; name: string }[];
};
type ContactRow = Omit<LetterContact, 'brandIds' | 'brands' | 'enabled'> & { brandIds: string; enabled: number; supplierId: string | null };

const CONTACT_WRITE_PERMISSIONS = ['inquiries.write', 'purchases.write', 'pricing.write'] as const;

function contactData(raw: Record<string, unknown>): LetterContactData {
  const text = (key: string, label: string, max: number, required = false) => boundedText(raw[key] ?? '', label, max, required);
  const email = text('email', '邮箱', 254);
  const rawSupplierId = raw.supplierId;
  const supplierId = rawSupplierId === undefined
    ? undefined
    : rawSupplierId === null || rawSupplierId === ''
      ? null
      : boundedText(rawSupplierId, '关联供应商编号', 100, true);
  const data = {
    ...(supplierId !== undefined ? { supplierId } : {}),
    companyName: text('companyName', '供应商或公司名称', 160, true),
    contactName: text('contactName', '联系人姓名', 80, true),
    salutation: text('salutation', '信函称呼', 100), email: email ? mailAddress(email) : '',
    phone: text('phone', '电话', 80), qq: text('qq', 'QQ', 80),
    notes: text('notes', '内部备注', 2000), sourceReference: text('sourceReference', '资料来源', 2000),
    brandIds: raw.brandIds, enabled: raw.enabled,
  };
  if (!data.email && !data.phone && !data.qq) throw new LetterError('请至少填写邮箱、电话或 QQ 中的一项');
  if (typeof data.enabled !== 'boolean' || !Array.isArray(data.brandIds) || data.brandIds.length > 50
    || data.brandIds.some(id => typeof id !== 'string' || !id.trim() || id.length > 100)
    || new Set(data.brandIds).size !== data.brandIds.length) throw new LetterError('品牌或启用状态不正确');
  return { ...data, brandIds: [...data.brandIds].sort() } as LetterContactData;
}

async function resolveSupplierIdForContact(
  db: Db,
  explicit: string | null | undefined,
  companyName: string,
  before: LetterContact | null,
): Promise<string | null> {
  if (explicit !== undefined) {
    if (explicit === null) return null;
    const found = await db.supplier.findUnique({ where: { id: explicit }, select: { id: true } });
    if (!found) throw new LetterError('关联供应商不存在，请刷新后重试', 409);
    return found.id;
  }
  if (before && before.companyName === companyName) {
    return before.supplierId ?? null;
  }
  const matched = await db.supplier.findUnique({ where: { name: companyName.trim() }, select: { id: true } });
  return matched?.id ?? null;
}

async function brandsFor(db: Db, ids: string[]) {
  const brands = await db.brand.findMany({ where: { id: { in: ids } }, select: { id: true, name: true }, orderBy: { id: 'asc' } });
  if (brands.length !== ids.length) throw new LetterError('关联品牌已变化，请重新选择', 409);
  return brands;
}

export async function readContact(db: Db, id: string): Promise<LetterContact> {
  const rows = await db.$queryRaw<ContactRow[]>`SELECT id,supplierId,companyName,contactName,salutation,email,phone,qq,brandIds,notes,sourceReference,enabled,revision,updatedAt FROM BusinessLetterContact WHERE id=${id}`;
  if (!rows[0]) throw new LetterError('联系人不存在，请刷新通讯录', 404);
  const row = rows[0];
  const brandIds = JSON.parse(row.brandIds) as string[];
  return { ...row, supplierId: row.supplierId ?? null, enabled: Boolean(row.enabled), brandIds, brands: await brandsFor(db, brandIds) };
}

type ContactListOptions = { page?: number; limit?: number; brandIds?: string[]; company?: string; supplierId?: string | null };

export async function listLetterContacts(search = '', { page = 1, limit = 100, brandIds, company, supplierId }: ContactListOptions = {}, db: Db = prisma) {
  const query = boundedText(search, '检索内容', 160, false);
  const pattern = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
  const companyPattern = company === undefined ? null : '%' + boundedText(company, '供应商或公司名称', 160).replace(/[\\%_]/g, '\\$&') + '%';
  const brandFilter = brandIds ? Prisma.sql`AND EXISTS (SELECT 1 FROM json_each(c.brandIds) WHERE value IN (SELECT value FROM json_each(${JSON.stringify(brandIds)})))` : Prisma.empty;
  const companyFilter = companyPattern ? Prisma.sql`AND c.companyName LIKE ${companyPattern} ESCAPE '\\'` : Prisma.empty;
  const supplierFilter = supplierId === undefined
    ? Prisma.empty
    : supplierId === null
      ? Prisma.sql`AND c.supplierId IS NULL`
      : Prisma.sql`AND c.supplierId = ${supplierId}`;
  const rows = await db.$queryRaw<Array<{ id: string }>>`SELECT c.id FROM BusinessLetterContact c
    WHERE (c.companyName LIKE ${pattern} ESCAPE '\\' OR c.contactName LIKE ${pattern} ESCAPE '\\'
      OR c.email LIKE ${pattern} ESCAPE '\\' OR c.phone LIKE ${pattern} ESCAPE '\\' OR c.qq LIKE ${pattern} ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM json_each(c.brandIds) j JOIN Brand b ON b.id=j.value WHERE b.name LIKE ${pattern} ESCAPE '\\'))
      ${brandFilter} ${companyFilter} ${supplierFilter}
    ORDER BY c.enabled DESC,c.companyName,c.contactName,c.id LIMIT ${limit + 1} OFFSET ${(page - 1) * limit}`;
  return { contacts: await Promise.all(rows.slice(0, limit).map(row => readContact(db, row.id))), hasMore: rows.length > limit };
}

async function previewIn(db: Db, input: Record<string, unknown>) {
  const data = contactData(input);
  const id = input.id === undefined ? null : boundedText(input.id, '联系人编号', 100);
  const revision = id ? input.revision : 0;
  if (!Number.isInteger(revision) || Number(revision) < 0) throw new LetterError('缺少联系人版本');
  const before = id ? await readContact(db, id) : null;
  if (before && before.revision !== revision) throw new LetterError('联系人已被其他人修改，请重新加载后核对', 409);
  const supplierId = await resolveSupplierIdForContact(db, data.supplierId, data.companyName, before);
  const after = { ...data, supplierId, brands: await brandsFor(db, data.brandIds) };
  return { id, revision: Number(revision), before, after,
    previewHash: letterHash({ id, revision, before, after }) };
}

export async function previewLetterContact(input: Record<string, unknown>, tx?: Prisma.TransactionClient) {
  return tx ? previewIn(tx, input) : prisma.$transaction(db => previewIn(db, input));
}

export async function saveLetterContact(input: Record<string, unknown>, actor: Actor, tx?: Prisma.TransactionClient) {
  const save = async (db: Prisma.TransactionClient) => {
    const user = await db.user.findUnique({ where: { id: actor.id } });
    const permissions = user && user.role === 'admin' && !user.isFrozen && user.approvalStatus === 'approved'
      ? await getAdminPermissions(user, db)
      : [];
    if (!user || !CONTACT_WRITE_PERMISSIONS.some((key) => permissions.includes(key))) {
      throw new LetterError('当前账号没有通讯录维护权限', 403);
    }
    const preview = await previewIn(db, input);
    if (input.confirm !== true || input.previewHash !== preview.previewHash) throw new LetterError('请先预览并确认当前联系人资料', 409);
    const id = preview.id || `contact_${preview.previewHash}`;
    const d = preview.after; const now = new Date().toISOString(); const brands = JSON.stringify(d.brandIds);
    const supplierId = d.supplierId ?? null;
    if (preview.before) {
      const n = await db.$executeRaw`UPDATE BusinessLetterContact SET supplierId=${supplierId},companyName=${d.companyName},contactName=${d.contactName},salutation=${d.salutation},email=${d.email},phone=${d.phone},qq=${d.qq},brandIds=${brands},notes=${d.notes},sourceReference=${d.sourceReference},enabled=${Number(d.enabled)},revision=revision+1,updatedAt=${now},updatedBy=${actor.id} WHERE id=${id} AND revision=${preview.revision}`;
      if (n !== 1) throw new LetterError('联系人已被其他人修改，请重新加载后核对', 409);
    } else {
      const n = await db.$executeRaw`INSERT OR IGNORE INTO BusinessLetterContact (id,supplierId,companyName,contactName,salutation,email,phone,qq,brandIds,notes,sourceReference,enabled,revision,updatedAt,updatedBy) VALUES (${id},${supplierId},${d.companyName},${d.contactName},${d.salutation},${d.email},${d.phone},${d.qq},${brands},${d.notes},${d.sourceReference},${Number(d.enabled)},1,${now},${actor.id})`;
      if (n === 0) {
        const existing = await readContact(db, id);
        if (
          existing.revision !== 1
          || existing.supplierId !== supplierId
          || letterHash({ ...contactData({ ...existing, supplierId: undefined }), brands: existing.brands })
            !== letterHash({ ...contactData({ ...d, supplierId: undefined }), brands: d.brands })
        ) {
          throw new LetterError('此前确认的联系人已保存并修改，请重新加载后核对', 409);
        }
        return existing;
      }
    }
    const after = await readContact(db, id);
    await writeAuditLog({ actorId: actor.id, actorEmail: user.email, action: 'business_letter.contact_saved', resource: 'inquiries',
      targetType: 'BusinessLetterContact', targetId: id, before: preview.before, after }, db);
    return after;
  };
  return tx ? save(tx) : prisma.$transaction(save);
}

/** Contact identity joins the exact message approval; directory edits cannot redirect an approved letter. */
export async function letterContactSource(db: Db, id: unknown, revision: unknown, to: unknown) {
  const contact = await readContact(db, boundedText(id, '联系人编号', 100));
  if (!contact.enabled || !contact.email || contact.revision !== revision) throw new LetterError('联系人已修改或停用，请重新选择并预览', 409);
  if (contact.email.toLowerCase() !== mailAddress(to).toLowerCase()) throw new LetterError('收件地址与所选联系人不一致，请重新选择或改用手工填写', 409);
  return { id: contact.id, revision: contact.revision, companyName: contact.companyName, contactName: contact.contactName,
    email: contact.email, salutation: contact.salutation, brands: contact.brands };
}
