import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { getAdminPermissions, requireAdmin } from '@/lib/session';
import { checkPermission, leaderBlock, mutationToken, promotionBlocked, recordManualTier, revokeSessions, templateChanges, verifyMutation } from '@/lib/admin-user-mutations';
import type { Prisma } from '@prisma/client';
import { customerApprovalChanges, customerProfileFieldsChanged, tierChangeRequiresPricing } from '@/lib/customer-profile-permissions';
import { TIERS } from '@/lib/discount';
import { writeAuditLog } from '@/lib/audit';
import { validatePointsTarget } from '@/lib/points';
import { defaultRebateExpiryAt } from '@/lib/points-dual-wallet-service';
import { isAdminEmail, normalizeEmail } from '@/lib/auth-helpers';
import { buildLegacyInstitution, buildLegacySchoolFields, type InstitutionProfileInput } from '@/data/institution-profile';
import { validateNewPasswordLengthRange } from '@/lib/password-policy';
import { normalizeChinaMobilePhone } from '@/lib/sms-verification';
import { normalizeAdminIdentity } from '@/lib/identity-options';
import { settleInvitationRewardIfEligible } from '@/lib/invitation-service';

function isEmptyBrandDiscounts(value: unknown): boolean {
  return value === null || value === '' || (typeof value === 'object' && value !== null && !Array.isArray(value) && Object.keys(value as object).length === 0);
}

function parseBrandDiscountsPayload(brandDiscounts: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (isEmptyBrandDiscounts(brandDiscounts)) {
    return { ok: true, value: null };
  }
  try {
    const parsed = typeof brandDiscounts === 'string' ? JSON.parse(brandDiscounts) : brandDiscounts;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'brandDiscounts 需为合法 JSON 对象' };
    }
    for (const [, rate] of Object.entries(parsed as Record<string, number>)) {
      if (typeof rate !== 'number' || rate < 0 || rate > 2) {
        return { ok: false, error: '品牌折扣率需在 0~2 之间' };
      }
    }
    if (Object.keys(parsed as object).length === 0) {
      return { ok: true, value: null };
    }
    return { ok: true, value: JSON.stringify(parsed) };
  } catch {
    return { ok: false, error: 'brandDiscounts 需为合法 JSON 格式' };
  }
}

/**
 * 更新用户资料。
 * 权限：管理员。修改身份等客户资料需要 customers.write（用户管理）。
 * 身份只接受客户可选值与内部角色，也允许清空。与当前值相同的历史自由文本可以原样保存。
 */
export async function updateAdminUser(req: NextRequest, pathId?: string) {
  const body = await req.json().catch(() => null);
  const token = mutationToken(req, body ?? {});
  // Resolve the active administrator before classifying the mutation. Pricing-only
  // edits are intentionally allowed for scoped finance staff without customers.write.
  const user = await requireAdmin();
  if (user instanceof NextResponse) return user;
  try {
    const permissions = await getAdminPermissions(user);
    const canReadCustomers = permissions.includes('customers.read');
    const userId = pathId ?? body?.userId;
    if (typeof userId !== 'string' || !userId || !body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'userId required' }, { status: 400 });
    }
    const {
      deactivated, deactivatedReason, sourceTemplateId,
      name,
      email,
      password,
      role,
      institution,
      department,
      institutionType,
      institutionName,
      institutionUnit,
      institutionDepartment,
      institutionFacility,
      piLab,
      affiliatedLab,
      phone,
      identity,
      discountRate,
      brandDiscounts,
      tier,
      points,
      rebatePoints,
      cashWalletCents,
      bluePoints,
      isNewUser,
      approvalStatus,
      isBlacklisted,
      isFrozen,
    } = body;

    const select = {
      sourceTemplateId: true, deactivatedAt: true, deactivatedReason: true,
      tierBelowSince: true, tierEvaluatedAt: true, updatedAt: true,
      id: true,
      email: true,
      name: true,
      role: true,
      points: true,
      rebatePoints: true,
      pendingRebatePoints: true,
      cashWalletCents: true,
      phone: true,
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
      identity: true,
      approvalStatus: true,
      isBlacklisted: true,
      isFrozen: true,
      isNewUser: true,
      registrationStage: true,
      kycStatus: true,
      tier: true,
    } as const;
    const targetUser = await prisma.user.findUnique({ where: { id: userId }, select });
    if (!targetUser) {
      return NextResponse.json({ error: '用户不存在' }, { status: 404 });
    }

    const responseFields = (saved: NonNullable<typeof targetUser>) => canReadCustomers ? saved : {
      id: saved.id,
      tier: saved.tier,
      sourceTemplateId: saved.sourceTemplateId,
      tierBelowSince: saved.tierBelowSince,
      tierEvaluatedAt: saved.tierEvaluatedAt,
      updatedAt: saved.updatedAt,
    };

    if ((tier !== undefined && typeof tier !== 'string') ||
        (approvalStatus !== undefined && !['pending', 'approved', 'rejected'].includes(approvalStatus)) ||
        [isNewUser, isFrozen, isBlacklisted, deactivated].some(v => v !== undefined && typeof v !== 'boolean') ||
        (deactivatedReason != null && typeof deactivatedReason !== 'string') ||
        (role !== undefined && !['customer', 'admin'].includes(role)) ||
        (sourceTemplateId != null && (typeof sourceTemplateId !== 'string' || !sourceTemplateId.trim())) ||
        (sourceTemplateId != null && (discountRate !== undefined || brandDiscounts !== undefined))) {
      return NextResponse.json({ error: '无效的账户参数' }, { status: 400 });
    }
    if (cashWalletCents !== undefined || bluePoints !== undefined) {
      return NextResponse.json({ error: '蓝色积分不支持在客户资料页直接编辑，请前往「蓝色积分注入」页面操作' }, { status: 400 });
    }
    const tierChanged = tierChangeRequiresPricing(targetUser.tier, tier);
    const pricingFieldsPresent = discountRate !== undefined || brandDiscounts !== undefined || tierChanged || sourceTemplateId !== undefined;
    const roleChanging = role !== undefined && role !== targetUser.role;
    const approvalChanges = customerApprovalChanges(targetUser, body);
    const hasStatusChange = approvalStatus !== undefined || isNewUser !== undefined || isBlacklisted !== undefined ||
      isFrozen !== undefined || deactivated !== undefined;
    const customerFieldsRequested = [
      'name', 'email', 'password', 'role', 'institution', 'department', 'institutionType', 'institutionName',
      'institutionUnit', 'institutionDepartment', 'institutionFacility', 'piLab', 'affiliatedLab', 'phone',
      'identity', 'isNewUser', 'approvalStatus', 'isBlacklisted', 'isFrozen', 'deactivated', 'deactivatedReason',
    ].some(field => Object.hasOwn(body, field));
    const sensitive = targetUser.role === 'admin' || role === 'admin' || isAdminEmail(targetUser.email);
    // A legacy or path-based read-only save may echo unchanged fields. Never perform a write in that case.
    if (!sensitive && !roleChanging && deactivated === undefined && deactivatedReason === undefined &&
        !pricingFieldsPresent && points === undefined && rebatePoints === undefined && !customerProfileFieldsChanged(targetUser, body)) {
      if (tier !== undefined && !TIERS.some(t => t.name === tier)) {
        return NextResponse.json({ error: '无效的客户等级' }, { status: 400 });
      }
      const reader = await requireAdmin('customers.read');
      if (!(reader instanceof NextResponse)) {
        return NextResponse.json({ success: true, user: responseFields(targetUser) });
      }
      if (!canReadCustomers && tier !== undefined && !customerFieldsRequested) {
        const pricingAdmin = await checkPermission('pricing.write', token);
        if (pricingAdmin instanceof NextResponse) return pricingAdmin;
        return NextResponse.json({ success: true, user: responseFields(targetUser) });
      }
      return reader;
    }
    if (customerFieldsRequested || (!pricingFieldsPresent && points === undefined && rebatePoints === undefined)) {
      const writer = await checkPermission('customers.write', token);
      if (writer instanceof NextResponse) return writer;
    }
    if (pricingFieldsPresent) {
      const pricingAdmin = await checkPermission('pricing.write', token);
      if (pricingAdmin instanceof NextResponse) return pricingAdmin;
    }
    if (points !== undefined || rebatePoints !== undefined) {
      const pointsAdmin = await checkPermission('points.write', token);
      if (pointsAdmin instanceof NextResponse) return pointsAdmin;
    }
    if (sensitive) {
      const rolesAdmin = await checkPermission('roles.manage', token);
      if (rolesAdmin instanceof NextResponse) return rolesAdmin;
      // The old form always echoes isFrozen:false when promoting an active customer.
      const changingAdminStatus = targetUser.role === 'admin' &&
        (roleChanging || Object.keys(approvalChanges).length > 0);
      if (changingAdminStatus || isFrozen === true || deactivated === true || isBlacklisted === true) {
        return NextResponse.json({ error: '冻结、停用或受限账户不能设为管理员，管理员状态请通过权限管理页面操作' }, { status: 403 });
      }
    }
    if (deactivated && userId === user.id) return NextResponse.json({ error: '不能停用当前登录账号' }, { status: 403 });
    if (
      targetUser.role !== 'admin'
      && approvalChanges.approvalStatus === 'approved'
      && targetUser.registrationStage === 'email_verified'
    ) {
      return NextResponse.json(
        {
          error: '该用户尚未完成手机号与机构资料填写，暂不可审核通过',
          code: 'PROFILE_INCOMPLETE_APPROVAL_BLOCKED',
        },
        { status: 409 },
      );
    }
    if (
      targetUser.role !== 'admin'
      && approvalChanges.approvalStatus === 'approved'
      && targetUser.kycStatus === 'pending'
    ) {
      return NextResponse.json(
        {
          error: '该用户有待审核的身份认证照片，请先在详情抽屉核验照片后再通过',
          code: 'KYC_REVIEW_REQUIRED',
        },
        { status: 409 },
      );
    }

    // ---- 先完成全部校验，再统一写入 ----
    const updateData: Prisma.UserUpdateManyMutationInput = {};
    const now = new Date();
    if (deactivated === true) {
      updateData.deactivatedAt = targetUser.deactivatedAt ?? now;
      updateData.deactivatedReason = deactivatedReason?.trim() || null;
    } else if (deactivated === false) {
      updateData.deactivatedAt = null;
      updateData.deactivatedReason = null;
    }
    if (discountRate !== undefined || brandDiscounts !== undefined) updateData.sourceTemplateId = null;
    if (tierChanged) updateData.tierBelowSince = null;

    if (typeof name === 'string') updateData.name = name.trim() || null;
    const hasStructuredProfile = institutionType !== undefined || institutionName !== undefined || institutionUnit !== undefined || institutionDepartment !== undefined || institutionFacility !== undefined || piLab !== undefined || affiliatedLab !== undefined;
    if (hasStructuredProfile) {
      const profile: InstitutionProfileInput = {
        institutionType: typeof institutionType === 'string' ? institutionType.trim() : targetUser.institutionType ?? '',
        institutionName: typeof institutionName === 'string' ? institutionName.trim() : targetUser.institutionName ?? targetUser.school ?? targetUser.institution ?? '',
        institutionUnit: typeof institutionUnit === 'string' ? institutionUnit.trim() : targetUser.institutionUnit ?? targetUser.college ?? '',
        department: typeof institutionDepartment === 'string' ? institutionDepartment.trim() : typeof department === 'string' ? department.trim() : targetUser.department ?? targetUser.major ?? '',
        institutionFacility: typeof institutionFacility === 'string' ? institutionFacility.trim() : targetUser.institutionFacility ?? targetUser.building ?? '',
        piLab: typeof piLab === 'string' ? piLab.trim() : targetUser.piLab ?? '',
        affiliatedLab: typeof affiliatedLab === 'string' ? affiliatedLab.trim() || null : targetUser.affiliatedLab ?? null,
      };
      const legacy = buildLegacySchoolFields(profile);
      updateData.institution = buildLegacyInstitution(profile) || null;
      updateData.institutionType = profile.institutionType || null;
      updateData.institutionName = profile.institutionName || null;
      updateData.institutionUnit = profile.institutionUnit || null;
      updateData.department = profile.department || null;
      updateData.institutionFacility = profile.institutionFacility || null;
      updateData.school = legacy.school;
      updateData.college = legacy.college;
      updateData.major = legacy.major;
      updateData.building = legacy.building;
      updateData.piLab = profile.piLab || null;
      updateData.affiliatedLab = profile.affiliatedLab;
    } else {
      if (typeof institution === 'string') updateData.institution = institution.trim() || null;
      if (typeof department === 'string') updateData.department = department.trim() || null;
    }
    if (typeof phone === 'string') updateData.phone = normalizeChinaMobilePhone(phone) ?? (phone.trim() || null);
    if (identity !== undefined) {
      const normalizedIdentity = normalizeAdminIdentity(identity, targetUser.identity);
      if (!normalizedIdentity.ok) {
        return NextResponse.json({ error: '身份不在可选列表中' }, { status: 400 });
      }
      updateData.identity = normalizedIdentity.identity;
    }
    if (role === 'customer' || role === 'admin') updateData.role = role;

    if (typeof email === 'string' && email.trim()) {
      const nextEmail = normalizeEmail(email.trim());
      if (nextEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
        return NextResponse.json({ error: '邮箱格式无效' }, { status: 400 });
      }
      if (nextEmail !== targetUser.email.toLowerCase()) {
        if (isAdminEmail(nextEmail) || isAdminEmail(targetUser.email)) {
          return NextResponse.json({ error: '请通过权限管理页面操作管理员邮箱' }, { status: 403 });
        }
        const clash = await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM User WHERE lower(email) = ${nextEmail} LIMIT 1`;
        if (clash.length) {
          return NextResponse.json({ error: '该邮箱已被其他账号使用' }, { status: 409 });
        }
        updateData.email = nextEmail;
      }
    }

    if (typeof password === 'string' && password.length > 0) {
      const passwordLengthError = validateNewPasswordLengthRange(password);
      if (passwordLengthError) {
        return NextResponse.json({ error: passwordLengthError }, { status: 400 });
      }
      updateData.password = await bcrypt.hash(password, 12);
    }

    Object.assign(updateData, approvalChanges);
    if (isBlacklisted !== undefined) updateData.isBlacklisted = Boolean(isBlacklisted);
    if (isFrozen !== undefined) updateData.isFrozen = Boolean(isFrozen);

    if (discountRate !== undefined) {
      if (discountRate === null || discountRate === '') {
        updateData.discountRate = null;
      } else {
        const rate = typeof discountRate === 'number' || typeof discountRate === 'string' ? Number(discountRate) : NaN;
        if (!Number.isFinite(rate) || rate < 0 || rate > 2) {
          return NextResponse.json({ error: '折扣率需在 0~2 之间，如 0.85 表示 85 折' }, { status: 400 });
        }
        updateData.discountRate = rate;
      }
    }

    if (brandDiscounts !== undefined) {
      const parsed = parseBrandDiscountsPayload(brandDiscounts);
      if (!parsed.ok) {
        return NextResponse.json({ error: parsed.error }, { status: 400 });
      }
      updateData.brandDiscounts = parsed.value;
    }

    if (tier !== undefined) {
      if (tier !== targetUser.tier && !TIERS.some(t => t.name === tier)) {
        return NextResponse.json({ error: '无效的客户等级' }, { status: 400 });
      }
      updateData.tier = tier;
    }

    let pointsDelta: number | null = null;
    let nextPoints: number | null = null;
    if (points !== undefined) {
      const pts = typeof points === 'number'
        ? points
        : typeof points === 'string' && points.trim()
          ? Number(points)
          : Number.NaN;
      const validation = validatePointsTarget(pts);
      if (!validation.valid) {
        return NextResponse.json({ error: validation.error }, { status: 400 });
      }
      if (!Number.isInteger(pts)) {
        return NextResponse.json({ error: '积分必须是数字' }, { status: 400 });
      }
      nextPoints = pts;
      pointsDelta = pts - targetUser.points;
      updateData.points = pts;
    }

    let rebateDelta: number | null = null;
    let nextRebatePoints: number | null = null;
    if (rebatePoints !== undefined) {
      const pts = typeof rebatePoints === 'number'
        ? rebatePoints
        : typeof rebatePoints === 'string' && rebatePoints.trim()
          ? Number(rebatePoints)
          : Number.NaN;
      const validation = validatePointsTarget(pts);
      if (!validation.valid) {
        return NextResponse.json({ error: validation.error }, { status: 400 });
      }
      if (!Number.isInteger(pts)) {
        return NextResponse.json({ error: '绿色积分必须是整数' }, { status: 400 });
      }
      nextRebatePoints = pts;
      rebateDelta = pts - targetUser.rebatePoints;
      updateData.rebatePoints = pts;
    }

    const statusMessages: string[] = [];
    if (deactivated === true && !targetUser.deactivatedAt) statusMessages.push('账户已停用。');
    if (deactivated === false && targetUser.deactivatedAt) statusMessages.push('账户已重新启用。');
    if (approvalStatus === 'approved' && targetUser.approvalStatus !== 'approved') {
      statusMessages.push('账号审核已通过，可以正常使用账户功能。');
    }
    if (approvalStatus === 'rejected' && targetUser.approvalStatus !== 'rejected') {
      statusMessages.push('账号审核未通过，请联系客服了解详情。');
    }
    if (isBlacklisted === true && !targetUser.isBlacklisted) {
      statusMessages.push('账户限制已生效，当前无法提交订单或询价。');
    }
    if (isBlacklisted === false && targetUser.isBlacklisted) {
      statusMessages.push('账户限制已解除，可以恢复提交订单或询价。');
    }
    if (isFrozen === true && !targetUser.isFrozen) {
      statusMessages.push('账户已冻结：仍可登录，但无法看到折扣价格，也无法提交订单或询价。');
    }
    if (isFrozen === false && targetUser.isFrozen) {
      statusMessages.push('账户冻结已解除，折扣价格与下单询价功能已恢复。');
    }

    const notifyEmail = typeof updateData.email === 'string' ? updateData.email : targetUser.email;
    const shouldNotifyApproval = isNewUser === false && approvalStatus === undefined
      && Object.keys(approvalChanges).length > 0;

    // The workbench's single-user lifecycle actions use the same step-up policy as batch.
    const denied = await verifyMutation(user, token, sensitive || deactivated !== undefined);
    if (denied) return denied;
    return await prisma.$transaction(async tx => {
      if (deactivated) {
        const blocked = await leaderBlock(tx, [userId]);
        if (blocked) return blocked;
      }
      if (sensitive && user.id !== userId && !isAdminEmail(user.email)) {
        const superAdmins = await tx.adminUserRole.findMany({
          where: { userId: { in: [user.id, userId] }, role: { key: 'super_admin' } }, select: { userId: true },
        });
        if ((isAdminEmail(targetUser.email) || superAdmins.some(a => a.userId === userId)) &&
            !superAdmins.some(a => a.userId === user.id)) {
          return NextResponse.json({ error: '仅超级管理员可修改超级管理员账号' }, { status: 403 });
        }
      }
      if (sourceTemplateId !== undefined) {
        const changes = await templateChanges(tx, sourceTemplateId);
        if (!changes) return NextResponse.json({ error: '模板不存在' }, { status: 404 });
        if (sourceTemplateId !== null || targetUser.sourceTemplateId) Object.assign(updateData, { ...changes, ...updateData });
        else updateData.sourceTemplateId = null;
      }
      const current = await tx.user.findUnique({
        where: { id: userId }, select: {
          updatedAt: true, points: true, rebatePoints: true, role: true, tier: true, email: true, phone: true,
          isFrozen: true, isBlacklisted: true, deactivatedAt: true,
        },
      });
      if (current && sensitive) {
        const blocked = promotionBlocked(current);
        if (blocked) return blocked;
      }
      if (!current || current.email !== targetUser.email || current.phone !== targetUser.phone ||
          current.updatedAt.getTime() !== targetUser.updatedAt.getTime() ||
          current.points !== targetUser.points || current.rebatePoints !== targetUser.rebatePoints ||
          current.role !== targetUser.role || current.tier !== targetUser.tier) {
        return NextResponse.json({ error: '资料已被其他操作修改，请刷新后重试' }, { status: 409 });
      }
      const phoneChanged = updateData.phone !== undefined && updateData.phone !== current.phone;
      const contactChanged = phoneChanged || updateData.email !== undefined;
      if (phoneChanged) {
        updateData.phoneVerifiedAt = null;
      }
      if (updateData.email !== undefined) updateData.emailVerified = null;
      if (contactChanged) {
        updateData.resetToken = null;
        updateData.resetTokenExpiry = null;
        // Invalidate unused codes in both the unified and legacy MFA stores.
        const invalidate = { where: { userId, usedAt: null }, data: { usedAt: now } };
        await tx.recoveryCode.updateMany(invalidate);
        await tx.mfaRecoveryCode.updateMany(invalidate);
      }
      const updatedUser = await tx.user.update({ where: { id: userId }, data: updateData, select });
      if (tierChanged) await recordManualTier(tx, [targetUser], tier, user.id, now);
      if (deactivated || roleChanging || updateData.password || contactChanged) await revokeSessions(tx, [userId], now);

      if (pointsDelta != null && pointsDelta !== 0 && nextPoints != null) {
        await tx.pointsLog.create({
          data: {
            userId,
            delta: pointsDelta,
            type: 'admin_adjust',
            reason: 'admin/users/update 编辑',
            adminEmail: user.email,
          },
        });
      }

      if (rebateDelta != null && rebateDelta !== 0 && nextRebatePoints != null) {
        await tx.pointsLog.create({
          data: {
            userId,
            delta: rebateDelta,
            type: 'admin_adjust',
            walletType: 'rebate_points',
            expiresAt: rebateDelta > 0 ? defaultRebateExpiryAt(now) : null,
            reason: '客户管理页面调整绿色积分',
            adminEmail: user.email,
          },
        });
      }

      if (statusMessages.length > 0) {
        await tx.notification.create({
          data: {
            userId, email: notifyEmail,
            role: 'customer',
            type: 'account_status_changed',
            title: '账户状态更新',
            content: statusMessages.join(' '),
            linkUrl: '/account',
            metadata: JSON.stringify({ userId }),
          },
        });
      }

      if (shouldNotifyApproval) {
        await tx.notification.create({
          data: {
            userId, email: notifyEmail,
            role: 'customer',
            type: 'approval',
            title: '账户审核已通过',
            content: '您的账户已通过审核，现在可以正常使用所有功能。',
          },
        });
      }
      if (approvalChanges.approvalStatus === 'approved') {
        await settleInvitationRewardIfEligible(tx, userId, now, {
          id: user.id,
          email: user.email,
        });
      }
      await writeAuditLog({
        actorId: user.id, actorEmail: user.email,
        action: hasStatusChange ? 'customer.account_status_changed' : (points !== undefined || rebatePoints !== undefined) ? 'points.adjusted' : 'customer.profile_changed',
        resource: (points !== undefined || rebatePoints !== undefined) ? 'points' : 'customers',
        targetType: 'User', targetId: userId, before: targetUser, after: updatedUser, reason: '客户管理页面修改',
      }, tx);
      return NextResponse.json({ success: true, user: {
        ...responseFields(updatedUser),
        ...(discountRate !== undefined ? { discountRate: updateData.discountRate } : {}),
        ...(brandDiscounts !== undefined ? { brandDiscounts: updateData.brandDiscounts } : {}),
      } });
    });
  } catch (err) {
    console.error('[admin/users/update]', err);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
