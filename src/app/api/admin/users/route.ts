import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { reportError } from '@/lib/errorReporting';
import { TIERS, DEFAULT_TIER } from '@/lib/discount';
import { getAdminPermissions, requireAdmin } from '@/lib/session';
import { adminUserReadAccess, listAdminUsers } from '@/lib/admin-user-query';
import { checkPermission, mutationToken, verifyMutation } from '@/lib/admin-user-mutations';
import { POST as batch } from './batch/route';
import { writeAuditLog } from '@/lib/audit';
import { normalizeEmail, isAdminEmail } from '@/lib/auth-helpers';
import { buildLegacyInstitution, buildLegacySchoolFields, type InstitutionProfileInput } from '@/data/institution-profile';
import { validateNewPasswordLengthRange } from '@/lib/password-policy';

function generateUserId() {
  return `usr_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const token = mutationToken(req, body ?? {});
  const admin = await checkPermission('customers.write', token);
  if (admin instanceof NextResponse) return admin;

  try {
    if (!body || (body.role !== undefined && !['customer', 'admin'].includes(body.role)) ||
        (body.approvalStatus !== undefined && !['approved', 'pending', 'rejected'].includes(body.approvalStatus)) ||
        (body.tier !== undefined && !TIERS.some(t => t.name === body.tier))) {
      return NextResponse.json({ error: '无效的用户参数' }, { status: 400 });
    }
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const emailRaw = typeof body.email === 'string' ? body.email.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (isAdminEmail(emailRaw)) {
      return NextResponse.json({ error: '系统管理员邮箱请通过权限管理页面创建' }, { status: 403 });
    }
    const role = body.role === 'admin' ? 'admin' : 'customer';
    const institution = typeof body.institution === 'string' ? body.institution.trim() : '';
    const institutionType = typeof body.institutionType === 'string' ? body.institutionType.trim() : '';
    const institutionProfile: InstitutionProfileInput = {
      institutionType: institutionType || (typeof body.school === 'string' && body.school.trim() ? '高校' : ''),
      institutionName: typeof body.institutionName === 'string' ? body.institutionName.trim() : (typeof body.school === 'string' ? body.school.trim() : institution),
      institutionUnit: typeof body.institutionUnit === 'string' ? body.institutionUnit.trim() : (typeof body.college === 'string' ? body.college.trim() : ''),
      department: typeof body.institutionDepartment === 'string' ? body.institutionDepartment.trim() : (typeof body.department === 'string' ? body.department.trim() : (typeof body.major === 'string' ? body.major.trim() : '')),
      institutionFacility: typeof body.institutionFacility === 'string' ? body.institutionFacility.trim() : (typeof body.building === 'string' ? body.building.trim() : ''),
      piLab: typeof body.piLab === 'string' ? body.piLab.trim() : '',
      affiliatedLab: typeof body.affiliatedLab === 'string' ? body.affiliatedLab.trim() || null : null,
    };
    const hasStructuredProfile = Boolean(
      body.institutionName || body.institutionUnit || body.institutionDepartment || body.institutionFacility || body.piLab || body.affiliatedLab,
    );
    const legacy = buildLegacySchoolFields(institutionProfile);
    const legacyInstitution = hasStructuredProfile ? buildLegacyInstitution(institutionProfile) : institution;
    const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
    const tier = body.tier ?? DEFAULT_TIER.name;
    const approvalStatus = body.approvalStatus ?? 'approved';
    if (tier !== DEFAULT_TIER.name) {
      const pricing = await checkPermission('pricing.write', token);
      if (pricing instanceof NextResponse) return pricing;
    }

    if (role === 'admin') {
      const rolesAdmin = await checkPermission('roles.manage', token);
      if (rolesAdmin instanceof NextResponse) return rolesAdmin;
    }

    if (!emailRaw) {
      return NextResponse.json({ error: '请填写邮箱' }, { status: 400 });
    }
    const email = normalizeEmail(emailRaw);
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: '邮箱格式无效' }, { status: 400 });
    }
    const passwordLengthError = validateNewPasswordLengthRange(password);
    if (passwordLengthError) {
      return NextResponse.json({ error: passwordLengthError }, { status: 400 });
    }

    const existing = await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM User WHERE lower(email) = ${email} LIMIT 1`;
    if (existing.length) {
      return NextResponse.json({ error: '该邮箱已存在' }, { status: 409 });
    }

    const denied = await verifyMutation(admin, token, role === 'admin');
    if (denied) return denied;
    const hashed = await bcrypt.hash(password, 12);
    const id = generateUserId();
    const created = await prisma.$transaction(async tx => {
      const created = await tx.user.create({
        data: {
          id,
          name: name || email.split('@')[0],
          email,
          password: hashed,
          role,
          institution: legacyInstitution || institution || null,
          department: institutionProfile.department || null,
          institutionType: hasStructuredProfile ? institutionProfile.institutionType || null : null,
          institutionName: hasStructuredProfile ? institutionProfile.institutionName || null : null,
          institutionUnit: hasStructuredProfile ? institutionProfile.institutionUnit || null : null,
          institutionFacility: hasStructuredProfile ? institutionProfile.institutionFacility || null : null,
          school: legacy.school,
          college: legacy.college,
          major: legacy.major,
          building: legacy.building,
          piLab: hasStructuredProfile ? institutionProfile.piLab || null : null,
          affiliatedLab: hasStructuredProfile ? institutionProfile.affiliatedLab : null,
          phone: phone || null,
          tier,
          approvalStatus,
          isNewUser: approvalStatus === 'pending',
          emailVerified: new Date(),
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          institution: true,
          department: true,
          institutionType: true,
          institutionName: true,
          institutionUnit: true,
          institutionFacility: true,
          school: true,
          college: true,
          major: true,
          building: true,
          piLab: true,
          affiliatedLab: true,
          phone: true,
          tier: true,
          approvalStatus: true,
          isNewUser: true,
          isFrozen: true,
          createdAt: true,
        },
      });

      await writeAuditLog({
        actorId: admin.id,
        actorEmail: admin.email,
        action: 'customer.created',
        resource: 'customers',
        targetType: 'User',
        targetId: created.id,
        after: created,
        reason: '管理员后台创建用户',
      }, tx);
      return created;
    });
    return NextResponse.json({ user: created }, { status: 201 });
  } catch (err) {
    reportError(err, { tags: { route: 'admin/users' }, extra: { method: 'POST' } });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function GET(req: Request) {
  const admin = await requireAdmin('customers.read');
  if (admin instanceof NextResponse) return admin;
  const access = adminUserReadAccess(await getAdminPermissions(admin));
  return NextResponse.json(await listAdminUsers(new URL(req.url).searchParams, access));
}

// Legacy bulk callers share authorization, notifications and per-user audit with /batch.
export const PATCH = batch;

/**
 * 停用客户，不物理删除。
 * 积分流水、授信账户、应收、兑换和后台角色都挂在用户上并级联删除；
 * 订单 customerId 只是 SetNull。硬删除会拆掉财务记录，订单还在但客户主体没了。
 */
export async function DELETE(req: Request) {
  const body = await req.json().catch(() => null);
  return batch(new Request(req.url, {
    method: 'POST', headers: req.headers, body: JSON.stringify({ ...body, action: 'deactivate' }),
  }));
}
