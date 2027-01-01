// The setup file assigns DATABASE_PATH before routes or fixtures import Prisma.
// Keep the fixture connection open until the test file's final afterAll.

import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { resolve } from 'node:path';

let _db: Database.Database | null = null;

export function createSecuritySessionTables(db: Database.Database) {
  db.exec(readFileSync('prisma/migrations/20260807150000_add_security_center_sessions/migration.sql', 'utf8'));
  db.exec(readFileSync('prisma/migrations/20260807170000_add_session_mfa_reauth/migration.sql', 'utf8'));
}

export function getTestDb(): Database.Database {
  if (_db) return _db;
  const dbPath = process.env.DATABASE_PATH!;
  _db = new Database(dbPath);
  _db.pragma('journal_mode = WAL');
  _db.pragma('foreign_keys = ON');

  _db.exec(`
    CREATE TABLE IF NOT EXISTS User (
      id TEXT PRIMARY KEY,
      name TEXT,
      email TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL DEFAULT 'customer',
      tier TEXT NOT NULL DEFAULT 'standard',
      points INTEGER NOT NULL DEFAULT 0,
      cash_wallet_cents INTEGER NOT NULL DEFAULT 0,
      rebate_points INTEGER NOT NULL DEFAULT 0,
      pending_rebate_points INTEGER NOT NULL DEFAULT 0,
      phone TEXT,
      phoneVerifiedAt DATETIME,
      phoneLastChangedAt DATETIME,
      institution TEXT,
      department TEXT,
      institutionType TEXT,
      institutionName TEXT,
      institutionUnit TEXT,
      institutionFacility TEXT,
      identity TEXT,
      advisorName TEXT,
      advisorPhone TEXT,
      school TEXT,
      college TEXT,
      major TEXT,
      building TEXT,
      piLab TEXT,
      affiliatedLab TEXT,
      resetToken TEXT,
      resetTokenExpiry DATETIME,
      googleEmail TEXT,
      alipayId TEXT,
      isNewUser INTEGER NOT NULL DEFAULT 1,
      isBlacklisted INTEGER NOT NULL DEFAULT 0,
      isFrozen INTEGER NOT NULL DEFAULT 0,
      sessionVersion INTEGER NOT NULL DEFAULT 0,
      deactivatedAt DATETIME,
      deactivatedReason TEXT,
      tierEvaluatedAt DATETIME,
      tierBelowSince DATETIME,
      avatar TEXT,
      alipayAvatar TEXT,
      alipayNickname TEXT,
      alipayGender TEXT,
      alipayCity TEXT,
      alipayProvince TEXT,
      wechatNickname TEXT,
      sex INTEGER,
      displayAvatarUrl TEXT,
      emailVerified DATETIME,
      password TEXT,
      approvalStatus TEXT DEFAULT 'approved',
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL,
      discountRate REAL,
      brandDiscounts TEXT,
      sourceTemplateId TEXT,
      legalAcceptedAt DATETIME,
      legalAcceptedIds TEXT,
      legalAcceptedSnapshot TEXT,
      registrationStage TEXT NOT NULL DEFAULT 'formal',
      profileCompletedAt DATETIME,
      kycStatus TEXT NOT NULL DEFAULT 'none',
      kycVerifiedAt DATETIME,
      kycDocType TEXT,
      kycReviewedBy TEXT,
      kycRejectReason TEXT
    );
    CREATE TABLE IF NOT EXISTS UserInvitation (
      id TEXT PRIMARY KEY,
      inviterId TEXT NOT NULL,
      token TEXT NOT NULL UNIQUE,
      inviteeName TEXT NOT NULL,
      inviteeEmail TEXT,
      inviteePhone TEXT,
      inviteeIdentity TEXT,
      institutionType TEXT,
      institutionName TEXT,
      institutionUnit TEXT,
      department TEXT,
      institutionFacility TEXT,
      piLab TEXT,
      note TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      rewardPoints INTEGER NOT NULL DEFAULT 2000,
      acceptedByUserId TEXT UNIQUE,
      acceptedAt DATETIME,
      rewardedAt DATETIME,
      revokedAt DATETIME,
      expiresAt DATETIME NOT NULL,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL,
      FOREIGN KEY (inviterId) REFERENCES User(id) ON DELETE CASCADE,
      FOREIGN KEY (acceptedByUserId) REFERENCES User(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS KycSubmission (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      docType TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      captureSource TEXT NOT NULL DEFAULT 'live_camera',
      consentAcceptedAt DATETIME NOT NULL,
      consentVersion TEXT NOT NULL,
      imageRelativePath TEXT,
      imageMimeType TEXT,
      imageSha256 TEXT,
      imageDeletedAt DATETIME,
      imageDeleteAfterAt DATETIME,
      reviewedAt DATETIME,
      reviewedBy TEXT,
      reviewNote TEXT,
      triggerContext TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL,
      FOREIGN KEY (userId) REFERENCES User(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS KycCaptureSession (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      tokenHash TEXT NOT NULL UNIQUE,
      docType TEXT,
      triggerContext TEXT,
      status TEXT NOT NULL DEFAULT 'waiting',
      submissionId TEXT,
      expiresAt DATETIME NOT NULL,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL,
      FOREIGN KEY (userId) REFERENCES User(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS Account (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      type TEXT NOT NULL,
      provider TEXT NOT NULL,
      providerAccountId TEXT NOT NULL,
      refresh_token TEXT,
      access_token TEXT,
      expires_at INTEGER,
      token_type TEXT,
      scope TEXT,
      id_token TEXT,
      session_state TEXT,
      UNIQUE(provider, providerAccountId)
    );
    CREATE TABLE IF NOT EXISTS AdminRole (
      id TEXT PRIMARY KEY,
      key TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT,
      isSystem INTEGER NOT NULL DEFAULT 1,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL
    );
    CREATE TABLE IF NOT EXISTS AdminPermission (
      id TEXT PRIMARY KEY,
      key TEXT NOT NULL UNIQUE,
      resource TEXT NOT NULL,
      action TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT
    );
    CREATE TABLE IF NOT EXISTS AdminRolePermission (
      roleId TEXT NOT NULL,
      permissionId TEXT NOT NULL,
      PRIMARY KEY (roleId, permissionId)
    );
    CREATE TABLE IF NOT EXISTS AdminUserRole (
      userId TEXT NOT NULL,
      roleId TEXT NOT NULL,
      assignedBy TEXT,
      assignedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (userId, roleId)
    );
    CREATE TABLE IF NOT EXISTS AdminMfaSetting (
      id TEXT PRIMARY KEY,
      scenarios TEXT NOT NULL,
      updatedByEmail TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL
    );
    CREATE TABLE IF NOT EXISTS AuditLog (
      id TEXT PRIMARY KEY,
      actorId TEXT,
      actorEmail TEXT,
      action TEXT NOT NULL,
      resource TEXT NOT NULL,
      targetType TEXT NOT NULL,
      targetId TEXT,
      beforeData TEXT,
      afterData TEXT,
      reason TEXT,
      metadata TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS TransientEntry (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      expiresAt DATETIME NOT NULL,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL
    );
    CREATE TABLE IF NOT EXISTS BackgroundTask (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      payload TEXT NOT NULL,
      result TEXT,
      priority INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      maxAttempts INTEGER NOT NULL DEFAULT 3,
      lastError TEXT,
      runAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      lockedAt DATETIME,
      lockedBy TEXT,
      completedAt DATETIME,
      dedupeKey TEXT UNIQUE,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL
    );
    CREATE TABLE IF NOT EXISTS VerificationToken (
      identifier TEXT NOT NULL,
      token TEXT NOT NULL UNIQUE,
      expires DATETIME NOT NULL,
      UNIQUE(identifier, token)
    );
    CREATE TABLE IF NOT EXISTS DiscountTemplate (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      discountRate REAL,
      brandDiscounts TEXT,
      description TEXT,
      createdAt DATETIME NOT NULL,
      updatedAt DATETIME NOT NULL
    );
    CREATE TABLE IF NOT EXISTS PointsLog (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      delta INTEGER NOT NULL,
      type TEXT NOT NULL,
      reason TEXT,
      relatedId TEXT,
      undoOfId TEXT UNIQUE,
      adminEmail TEXT,
      wallet_type TEXT NOT NULL DEFAULT 'legacy',
      expires_at DATETIME,
      expired_at DATETIME,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS PointsLog_wallet_type_expires_at_idx ON PointsLog(wallet_type, expires_at);
    CREATE TABLE IF NOT EXISTS ResearchGroup (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      points INTEGER NOT NULL DEFAULT 0,
      cash_wallet_cents INTEGER NOT NULL DEFAULT 0,
      rebate_points INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      locked INTEGER NOT NULL DEFAULT 0,
      lockedAt DATETIME,
      reviewedAt DATETIME,
      reviewedByEmail TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ResearchGroupMember (
      id TEXT PRIMARY KEY,
      groupId TEXT NOT NULL,
      userId TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL DEFAULT 'member',
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS GroupPointsLog (
      id TEXT PRIMARY KEY,
      groupId TEXT NOT NULL,
      delta INTEGER NOT NULL,
      type TEXT NOT NULL,
      reason TEXT,
      relatedId TEXT,
      actorUserId TEXT,
      adminEmail TEXT,
      wallet_type TEXT NOT NULL DEFAULT 'legacy',
      expires_at DATETIME,
      expired_at DATETIME,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS GroupPointsLog_wallet_type_expires_at_idx ON GroupPointsLog(wallet_type, expires_at);
    CREATE TABLE IF NOT EXISTS PointsTopup (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      targetType TEXT NOT NULL,
      groupId TEXT,
      points INTEGER NOT NULL,
      amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      outTradeNo TEXT UNIQUE,
      tradeNo TEXT,
      paidAt DATETIME,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL
    );
    CREATE TABLE IF NOT EXISTS PointsProduct (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      imageUrl TEXT,
      pointsCost INTEGER NOT NULL,
      stock INTEGER NOT NULL DEFAULT 0,
      category TEXT NOT NULL DEFAULT 'virtual',
      metadata TEXT,
      isActive INTEGER NOT NULL DEFAULT 1,
      isBlindBox INTEGER NOT NULL DEFAULT 0,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL
    );
    CREATE TABLE IF NOT EXISTS PointsRedemption (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      productId TEXT NOT NULL,
      productName TEXT NOT NULL,
      pointsCost INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      pointsReturned INTEGER NOT NULL DEFAULT 0,
      shippingInfo TEXT,
      trackingNumber TEXT,
      adminNote TEXT,
      variantName TEXT,
      createdAt DATETIME NOT NULL,
      updatedAt DATETIME NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Notification (
      id TEXT PRIMARY KEY,
      userId TEXT,
      email TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      isRead INTEGER NOT NULL DEFAULT 0,
      linkUrl TEXT,
      metadata TEXT,
      scope TEXT NOT NULL DEFAULT 'personal',
      requiresAck INTEGER NOT NULL DEFAULT 0,
      createdByUserId TEXT,
      deletedAt DATETIME,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS NotificationReceipt (
      id TEXT PRIMARY KEY,
      notificationId TEXT NOT NULL,
      userId TEXT NOT NULL,
      isRead INTEGER NOT NULL DEFAULT 0,
      acknowledgedAt DATETIME,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL,
      UNIQUE(notificationId, userId)
    );
    CREATE TABLE IF NOT EXISTS Address (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      address TEXT NOT NULL,
      institution TEXT,
      label TEXT,
      isDefault INTEGER NOT NULL DEFAULT 0,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL
    );
    CREATE TABLE IF NOT EXISTS InvoiceProfile (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      title TEXT NOT NULL,
      taxId TEXT NOT NULL,
      isDefault INTEGER NOT NULL DEFAULT 0,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL,
      FOREIGN KEY (userId) REFERENCES User(id) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX IF NOT EXISTS InvoiceProfile_userId_title_taxId_key ON InvoiceProfile(userId, title, taxId);
    CREATE INDEX IF NOT EXISTS InvoiceProfile_userId_isDefault_updatedAt_idx ON InvoiceProfile(userId, isDefault, updatedAt);
    CREATE TABLE IF NOT EXISTS Cart (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL UNIQUE,
      items TEXT NOT NULL,
      updatedAt DATETIME NOT NULL,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (userId) REFERENCES User(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS Inquiry (
      id TEXT PRIMARY KEY,
      checkoutAttemptId TEXT UNIQUE,
      checkout_request_fingerprint TEXT,
      has_unresolved_pricing INTEGER NOT NULL DEFAULT 0,
      userId TEXT,
      organization_id TEXT,
      owner_scope TEXT NOT NULL DEFAULT 'personal',
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      institution TEXT NOT NULL,
      department TEXT,
      address TEXT,
      notes TEXT,
      subtotal REAL NOT NULL DEFAULT 0,
      paymentMethod TEXT,
      leadTime TEXT,
      identity TEXT,
      advisorName TEXT,
      advisorPhone TEXT,
      status TEXT NOT NULL DEFAULT 'pending_quote',
      operationLogs TEXT NOT NULL DEFAULT '[]',
      ip TEXT,
      userAgent TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      archivedAt DATETIME
    );
    CREATE TABLE IF NOT EXISTS "Order" (
      id TEXT PRIMARY KEY,
      checkoutAttemptId TEXT UNIQUE,
      checkout_request_fingerprint TEXT,
      inquiryId TEXT,
      organization_id TEXT,
      owner_scope TEXT NOT NULL DEFAULT 'personal',
      addressId TEXT,
      email TEXT NOT NULL,
      customerId TEXT,
      created_by_admin_id TEXT,
      subtotal REAL NOT NULL,
      adjustmentTotal REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      paymentMethod TEXT,
      invoice_title TEXT,
      invoice_tax_id TEXT,
      addressName TEXT,
      addressPhone TEXT,
      addressText TEXT,
      addressInstitution TEXT,
      shippingMethod TEXT NOT NULL DEFAULT 'logistics',
      logisticsCompany TEXT,
      logisticsNumber TEXT,
      selfPickupPoint TEXT,
      dedicatedContact TEXT,
      dedicatedPhone TEXT,
      operationLogs TEXT NOT NULL DEFAULT '[]',
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL,
      archivedAt DATETIME
      ,paidAt DATETIME
      ,quoteSent INTEGER NOT NULL DEFAULT 0,
      quoteSentAt DATETIME,
      legalAcceptedIds TEXT,
      legalAcceptedSnapshot TEXT,
      pointsPersonal INTEGER NOT NULL DEFAULT 0,
      pointsGroup INTEGER NOT NULL DEFAULT 0,
      pointsGroupId TEXT,
      pointsDiscount REAL NOT NULL DEFAULT 0,
      pointsApplied INTEGER NOT NULL DEFAULT 0,
      pointsAppliedAt DATETIME,
      pointsRefundedPersonal INTEGER NOT NULL DEFAULT 0,
      pointsRefundedGroup INTEGER NOT NULL DEFAULT 0,
      pointsRefundedCash REAL NOT NULL DEFAULT 0,
      cash_wallet_cents_used INTEGER NOT NULL DEFAULT 0,
      cash_wallet_cents_refunded INTEGER NOT NULL DEFAULT 0,
      rebate_points_used INTEGER NOT NULL DEFAULT 0,
      rebate_points_refunded INTEGER NOT NULL DEFAULT 0,
      rebate_points_earned INTEGER NOT NULL DEFAULT 0,
      rebate_points_clawed_back INTEGER NOT NULL DEFAULT 0,
      rebate_points_policy_version TEXT,
      auto_close_at DATETIME,
      inquiry_order_seq INTEGER
    );
    CREATE UNIQUE INDEX IF NOT EXISTS Order_inquiryId_inquiryOrderSeq_key ON "Order"(inquiryId, inquiry_order_seq);
    CREATE INDEX IF NOT EXISTS Order_archivedAt_createdAt_idx ON "Order"(archivedAt, createdAt);
    CREATE INDEX IF NOT EXISTS Order_archivedAt_status_createdAt_idx ON "Order"(archivedAt, status, createdAt);
    CREATE TABLE IF NOT EXISTS user_devices (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      name TEXT,
      browser TEXT,
      operating_system TEXT,
      ip TEXT,
      last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      revoked_at DATETIME
    );
    CREATE INDEX IF NOT EXISTS user_devices_user_fingerprint_idx ON user_devices(user_id, fingerprint);
    CREATE INDEX IF NOT EXISTS user_devices_user_revoked_idx ON user_devices(user_id, revoked_at);
    CREATE TABLE IF NOT EXISTS Session (
      id TEXT PRIMARY KEY, sessionToken TEXT NOT NULL UNIQUE, userId TEXT NOT NULL, expires DATETIME NOT NULL
    );
    CREATE TABLE IF NOT EXISTS recovery_codes (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, authenticator_id TEXT, code_hash TEXT NOT NULL,
      pepper_version INTEGER NOT NULL DEFAULT 1, used_at DATETIME, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, code_hash)
    );
    CREATE TABLE IF NOT EXISTS MfaRecoveryCode (
      id TEXT PRIMARY KEY, userId TEXT NOT NULL, codeHash TEXT NOT NULL, usedAt DATETIME,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(userId, codeHash)
    );
    CREATE TABLE IF NOT EXISTS user_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      session_id TEXT NOT NULL UNIQUE,
      device_id TEXT,
      ip TEXT,
      user_agent TEXT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_mfa_at DATETIME,
      expires_at DATETIME,
      revoked_at DATETIME
    );
    CREATE INDEX IF NOT EXISTS user_sessions_user_revoked_seen_idx ON user_sessions(user_id, revoked_at, last_seen_at);
    CREATE INDEX IF NOT EXISTS user_sessions_device_idx ON user_sessions(device_id);
    CREATE TABLE IF NOT EXISTS PaymentAttempt (
      id TEXT PRIMARY KEY,
      orderId TEXT NOT NULL,
      provider TEXT NOT NULL,
      outTradeNo TEXT NOT NULL UNIQUE,
      amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'created',
      tradeNo TEXT,
      notifiedAt DATETIME,
      paidAt DATETIME,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL,
      FOREIGN KEY (orderId) REFERENCES "Order"(id) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX IF NOT EXISTS PaymentAttempt_active_alipay_order_key
    ON PaymentAttempt(orderId)
    WHERE provider = 'alipay' AND status IN ('created', 'redirected', 'WAIT_BUYER_PAY');
    CREATE TABLE IF NOT EXISTS Product (
      id TEXT PRIMARY KEY,
      catalogNumber TEXT NOT NULL,
      name TEXT NOT NULL,
      brand TEXT NOT NULL,
      price REAL NOT NULL,
      pricingMode TEXT NOT NULL DEFAULT 'fixed',
      originalPrice REAL,
      category TEXT,
      subcategory TEXT,
      type TEXT,
      spec TEXT,
      salesUnit TEXT,
      target TEXT,
      aliases TEXT,
      host TEXT,
      applications TEXT NOT NULL DEFAULT '[]',
      reactivity TEXT NOT NULL DEFAULT '[]',
      filterTags TEXT NOT NULL DEFAULT '[]',
      description TEXT,
      specificity TEXT,
      productUsage TEXT,
      speciesReactivity TEXT,
      speciesPredicted TEXT,
      inStock INTEGER NOT NULL DEFAULT 1,
      promotionalPrice REAL,
      promotion INTEGER NOT NULL DEFAULT 0,
      costPrice REAL,
      cost_tax_basis TEXT,
      cost_vat_rate REAL,
      minimumSalePrice REAL,
      subBrand TEXT,
      imageUrl TEXT,
      casNumber TEXT,
      hazardous INTEGER NOT NULL DEFAULT 0,
      isListed INTEGER NOT NULL DEFAULT 1,
      loginOnly INTEGER NOT NULL DEFAULT 0,
      leadTime TEXT,
      storageTemp TEXT,
      shippingWeightKg REAL,
      storageBuffer TEXT,
      expiryDate TEXT,
      lotNumber TEXT,
      cloneNumber TEXT,
      purity TEXT,
      molecularWeight REAL,
      isoelectricPoint REAL,
      concentration TEXT,
      cofaUrl TEXT,
      sdsUrl TEXT,
      pmids TEXT NOT NULL DEFAULT '[]',
      stockQuantity INTEGER NOT NULL DEFAULT -1,
      deletedAt DATETIME,
      brandRecordId TEXT,
      categoryRecordId TEXT,
      subcategoryRecordId TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL,
      UNIQUE(brand, catalogNumber)
    );
    CREATE INDEX IF NOT EXISTS Product_deletedAt_idx ON Product(deletedAt);
    CREATE INDEX IF NOT EXISTS Product_isListed_deletedAt_idx ON Product(isListed, deletedAt);
    CREATE TABLE IF NOT EXISTS ProductImage (
      id TEXT NOT NULL PRIMARY KEY,
      productId TEXT NOT NULL,
      url TEXT NOT NULL,
      application TEXT,
      applicationRaw TEXT,
      caption TEXT,
      kind TEXT NOT NULL DEFAULT 'validation',
      source TEXT,
      sortOrder INTEGER NOT NULL DEFAULT 0,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL,
      FOREIGN KEY (productId) REFERENCES Product(id) ON DELETE CASCADE ON UPDATE CASCADE
    );
    CREATE UNIQUE INDEX IF NOT EXISTS ProductImage_productId_url_key ON ProductImage(productId, url);
    CREATE INDEX IF NOT EXISTS ProductImage_productId_sortOrder_idx ON ProductImage(productId, sortOrder);
    CREATE INDEX IF NOT EXISTS ProductImage_productId_application_sortOrder_idx ON ProductImage(productId, application, sortOrder);
    CREATE TABLE IF NOT EXISTS ProductVariant (
      id TEXT PRIMARY KEY,
      productId TEXT NOT NULL,
      catalogNumber TEXT NOT NULL,
      spec TEXT NOT NULL,
      price REAL NOT NULL,
      originalPrice REAL,
      promotionalPrice REAL,
      costPrice REAL,
      cost_tax_basis TEXT,
      cost_vat_rate REAL,
      minimumSalePrice REAL,
      packageType TEXT,
      salesUnit TEXT,
      baseQuantity INTEGER NOT NULL DEFAULT 1,
      shippingWeightKg REAL,
      isActive INTEGER NOT NULL DEFAULT 1,
      source TEXT
    );
    CREATE TABLE IF NOT EXISTS Brand (
      id TEXT PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      slug TEXT UNIQUE,
      description TEXT,
      websiteUrl TEXT,
      logoUrl TEXT,
      isActive INTEGER NOT NULL DEFAULT 1,
      sortOrder INTEGER NOT NULL DEFAULT 0,
      defaultDiscountRate REAL,
      supplierQuoteRequiredAbove REAL,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Supplier (
      id TEXT PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      code TEXT UNIQUE,
      supplierType TEXT NOT NULL DEFAULT 'distributor',
      status TEXT NOT NULL DEFAULT 'active',
      region TEXT,
      websiteUrl TEXT,
      paymentTerms TEXT,
      notes TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL
    );
    CREATE INDEX IF NOT EXISTS Supplier_status_name_idx ON Supplier(status, name);
    CREATE TABLE IF NOT EXISTS SupplierBrandAgreement (
      id TEXT PRIMARY KEY,
      supplierId TEXT NOT NULL,
      brandKey TEXT NOT NULL,
      isPrimary INTEGER NOT NULL DEFAULT 0,
      priorityOrder INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      supplyScope TEXT NOT NULL DEFAULT 'full',
      procurementMode TEXT NOT NULL DEFAULT 'quote_outreach',
      portalOrderUrl TEXT,
      scopeNote TEXT,
      regularCostDiscountRate REAL,
      costTaxBasis TEXT NOT NULL DEFAULT 'included',
      costVatRate REAL,
      catalogVersion TEXT,
      catalogUrl TEXT,
      validFrom DATETIME,
      validUntil DATETIME,
      leadTimeNote TEXT,
      paymentTerms TEXT,
      notes TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL,
      FOREIGN KEY (supplierId) REFERENCES Supplier(id) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX IF NOT EXISTS SupplierBrandAgreement_supplierId_brandKey_key
      ON SupplierBrandAgreement(supplierId, brandKey);
    CREATE INDEX IF NOT EXISTS SupplierBrandAgreement_brandKey_isPrimary_priorityOrder_status_idx
      ON SupplierBrandAgreement(brandKey, isPrimary, priorityOrder, status);
    CREATE UNIQUE INDEX IF NOT EXISTS SupplierBrandAgreement_active_primary_brandKey_idx
      ON SupplierBrandAgreement(brandKey)
      WHERE isPrimary = 1 AND status = 'active';
    CREATE TABLE IF NOT EXISTS BusinessLetterContact (
      id TEXT PRIMARY KEY,
      supplierId TEXT,
      companyName TEXT NOT NULL,
      contactName TEXT NOT NULL,
      salutation TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      qq TEXT NOT NULL DEFAULT '',
      brandIds TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      sourceReference TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 0,
      revision INTEGER NOT NULL DEFAULT 1,
      updatedAt TEXT NOT NULL,
      updatedBy TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS BusinessLetterContact_companyName_contactName_idx
      ON BusinessLetterContact(companyName, contactName);
    CREATE INDEX IF NOT EXISTS BusinessLetterContact_supplierId_idx
      ON BusinessLetterContact(supplierId);
    CREATE TABLE IF NOT EXISTS ProductCategory (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT,
      parentId TEXT,
      description TEXT,
      isActive INTEGER NOT NULL DEFAULT 1,
      sortOrder INTEGER NOT NULL DEFAULT 0,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL,
      UNIQUE(parentId, name)
    );
    CREATE TABLE IF NOT EXISTS ProductAttribute (
      id TEXT PRIMARY KEY,
      productId TEXT NOT NULL,
      key TEXT NOT NULL,
      label TEXT NOT NULL,
      value TEXT NOT NULL,
      normalizedValue TEXT,
      unit TEXT,
      source TEXT,
      sortOrder INTEGER NOT NULL DEFAULT 0,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL,
      UNIQUE(productId, key, value)
    );
    -- Pre-adjustment history. The migration below rebuilds this table with
    -- nullable amounts, batch references and reasons, and creates the item flags.
    CREATE TABLE IF NOT EXISTS ProductPrice (
      id TEXT PRIMARY KEY,
      productId TEXT NOT NULL,
      variantId TEXT,
      kind TEXT NOT NULL,
      amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'CNY',
      startsAt DATETIME,
      endsAt DATETIME,
      isActive INTEGER NOT NULL DEFAULT 1,
      source TEXT,
      createdBy TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (productId) REFERENCES Product(id) ON DELETE CASCADE ON UPDATE CASCADE,
      FOREIGN KEY (variantId) REFERENCES ProductVariant(id) ON DELETE CASCADE ON UPDATE CASCADE
    );
    CREATE TABLE IF NOT EXISTS ProductPriceBreak (
      id TEXT PRIMARY KEY,
      productId TEXT NOT NULL,
      variantId TEXT,
      kind TEXT NOT NULL,
      label TEXT NOT NULL,
      salesUnit TEXT,
      baseQuantity INTEGER NOT NULL DEFAULT 1,
      listAmount REAL,
      publicAmount REAL,
      costAmount REAL,
      currency TEXT NOT NULL DEFAULT 'CNY',
      source TEXT,
      sourceSheet TEXT,
      sortOrder INTEGER NOT NULL DEFAULT 0,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL,
      FOREIGN KEY (variantId) REFERENCES ProductVariant(id) ON DELETE CASCADE ON UPDATE CASCADE
    );
    CREATE TABLE IF NOT EXISTS Promotion (
      id TEXT PRIMARY KEY, code TEXT UNIQUE, name TEXT NOT NULL, type TEXT NOT NULL, value REAL NOT NULL,
      ruleDefinition TEXT, ruleVersion INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'draft', startsAt DATETIME NOT NULL, endsAt DATETIME NOT NULL,
      priority INTEGER NOT NULL DEFAULT 0, exclusive INTEGER NOT NULL DEFAULT 1, createdBy TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt DATETIME NOT NULL
    );
    CREATE INDEX IF NOT EXISTS Promotion_status_startsAt_endsAt_idx ON Promotion(status, startsAt, endsAt);
    CREATE INDEX IF NOT EXISTS Promotion_priority_idx ON Promotion(priority);
    CREATE TABLE IF NOT EXISTS PromotionProduct (
      id TEXT PRIMARY KEY, promotionId TEXT NOT NULL, productId TEXT NOT NULL, variantId TEXT,
      groupKey TEXT NOT NULL DEFAULT 'main',
      UNIQUE(promotionId, productId, variantId),
      FOREIGN KEY (promotionId) REFERENCES Promotion(id) ON DELETE CASCADE ON UPDATE CASCADE,
      FOREIGN KEY (productId) REFERENCES Product(id) ON DELETE CASCADE ON UPDATE CASCADE,
      FOREIGN KEY (variantId) REFERENCES ProductVariant(id) ON DELETE CASCADE ON UPDATE CASCADE
    );
    CREATE INDEX IF NOT EXISTS PromotionProduct_productId_variantId_idx ON PromotionProduct(productId, variantId);
    CREATE TABLE IF NOT EXISTS ProductDocument (
      id TEXT PRIMARY KEY,
      productId TEXT NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      version TEXT,
      language TEXT DEFAULT 'zh-CN',
      source TEXT,
      sortOrder INTEGER NOT NULL DEFAULT 0,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL,
      UNIQUE(productId, type, url)
    );
    CREATE TABLE IF NOT EXISTS InquiryItem (
      id TEXT PRIMARY KEY,
      inquiryId TEXT NOT NULL,
      position INTEGER NOT NULL,
      productId TEXT,
      catalogNumber TEXT,
      name TEXT NOT NULL,
      unitPrice REAL,
      clientPrice REAL,
      quantity INTEGER NOT NULL DEFAULT 1,
      lineTotal REAL,
      leadTime TEXT,
      available INTEGER,
      ordered INTEGER NOT NULL DEFAULT 0,
      pricingSource TEXT,
      metadata TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL,
      UNIQUE(inquiryId, position),
      FOREIGN KEY(inquiryId) REFERENCES Inquiry(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS Quote (
      id TEXT PRIMARY KEY, inquiryId TEXT NOT NULL, version INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft', subtotal REAL NOT NULL, currency TEXT NOT NULL DEFAULT 'CNY',
      validUntil DATETIME, sentAt DATETIME, acceptedAt DATETIME,
      declineReasonCode TEXT, declineNote TEXT, declinedAt DATETIME, declinedByUserId TEXT, declinedByEmail TEXT,
      createdBy TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt DATETIME NOT NULL,
      UNIQUE(inquiryId, version)
    );
    CREATE TABLE IF NOT EXISTS QuoteItem (
      metadata TEXT,
      id TEXT PRIMARY KEY, quoteId TEXT NOT NULL, inquiryItemId TEXT, position INTEGER NOT NULL,
      productId TEXT, catalogNumber TEXT, name TEXT NOT NULL, unitPrice REAL NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1, orderedQty INTEGER NOT NULL DEFAULT 0, lineTotal REAL NOT NULL,
      leadTime TEXT, available INTEGER NOT NULL DEFAULT 1, notes TEXT,
      pricingSnapshot TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt DATETIME NOT NULL,
      UNIQUE(quoteId, position)
    );
    CREATE TABLE IF NOT EXISTS QuoteConfirmation (
      id TEXT PRIMARY KEY, quoteId TEXT NOT NULL, userId TEXT, email TEXT NOT NULL,
      action TEXT NOT NULL, details TEXT, ip TEXT, userAgent TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS InquiryFeedback (
      id TEXT PRIMARY KEY,
      inquiryId TEXT NOT NULL,
      quoteId TEXT,
      quoteVersion INTEGER,
      actorType TEXT NOT NULL,
      actorUserId TEXT,
      actorEmail TEXT NOT NULL,
      actorName TEXT,
      channel TEXT NOT NULL,
      channelReference TEXT,
      feedbackType TEXT NOT NULL,
      content TEXT NOT NULL,
      handlingStatus TEXT NOT NULL DEFAULT 'pending',
      handledByAdminId TEXT,
      handledByAdminEmail TEXT,
      handledAt DATETIME,
      resolutionNote TEXT,
      resolvedByQuoteId TEXT,
      clientRequestId TEXT,
      ip TEXT,
      userAgent TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL,
      FOREIGN KEY (inquiryId) REFERENCES Inquiry(id) ON DELETE CASCADE,
      FOREIGN KEY (quoteId) REFERENCES Quote(id) ON DELETE SET NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS InquiryFeedback_inquiryId_clientRequestId_key ON InquiryFeedback(inquiryId, clientRequestId);
    CREATE INDEX IF NOT EXISTS InquiryFeedback_inquiryId_createdAt_idx ON InquiryFeedback(inquiryId, createdAt);
    CREATE INDEX IF NOT EXISTS InquiryFeedback_inquiryId_handlingStatus_idx ON InquiryFeedback(inquiryId, handlingStatus);
    CREATE INDEX IF NOT EXISTS InquiryFeedback_quoteId_idx ON InquiryFeedback(quoteId);
    CREATE TABLE IF NOT EXISTS OrderItem (
      inventoryExempt INTEGER NOT NULL DEFAULT 0,
      id TEXT PRIMARY KEY,
      orderId TEXT NOT NULL,
      position INTEGER NOT NULL,
      productId TEXT,
      catalogNumber TEXT,
      name TEXT NOT NULL,
      brand TEXT,
      unitPrice REAL NOT NULL,
      clientPrice REAL,
      quantity INTEGER NOT NULL DEFAULT 1,
      quotedQuantity INTEGER,
      shippedQty INTEGER NOT NULL DEFAULT 0,
      leadTime TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      metadata TEXT,
      pricingSnapshot TEXT,
      margin_tier TEXT,
      real_time_margin_bps INTEGER,
      rebate_points_allocated INTEGER NOT NULL DEFAULT 0,
      cash_wallet_cents_allocated INTEGER NOT NULL DEFAULT 0,
      line_cash_paid_cents INTEGER NOT NULL DEFAULT 0,
      rebate_points_earned INTEGER NOT NULL DEFAULT 0,
      rebate_points_refunded INTEGER NOT NULL DEFAULT 0,
      cash_wallet_cents_refunded INTEGER NOT NULL DEFAULT 0,
      rebate_points_clawed_back INTEGER NOT NULL DEFAULT 0,
      returned_quantity INTEGER NOT NULL DEFAULT 0,
      points_snapshot TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL,
      UNIQUE(orderId, position),
      FOREIGN KEY(orderId) REFERENCES "Order"(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS OrderStatusHistory (
      id TEXT PRIMARY KEY,
      orderId TEXT NOT NULL,
      fromStatus TEXT,
      toStatus TEXT NOT NULL,
      actorId TEXT,
      actorEmail TEXT,
      reason TEXT,
      metadata TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(orderId) REFERENCES "Order"(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS OrderAddressSnapshot (
      id TEXT PRIMARY KEY, orderId TEXT UNIQUE NOT NULL, sourceAddressId TEXT,
      name TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL, institution TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS OrderAdjustment (
      id TEXT PRIMARY KEY, orderId TEXT NOT NULL, type TEXT NOT NULL, label TEXT NOT NULL,
      amount REAL NOT NULL, reason TEXT, createdBy TEXT, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS Shipment (
      idempotencyKey TEXT, idempotencyFingerprint TEXT,
      id TEXT PRIMARY KEY, orderId TEXT NOT NULL, method TEXT NOT NULL DEFAULT 'logistics',
      status TEXT NOT NULL DEFAULT 'pending', carrier TEXT, trackingNumber TEXT, pickupPoint TEXT,
      contactName TEXT, contactPhone TEXT, note TEXT, shippedAt DATETIME, deliveredAt DATETIME,
      createdBy TEXT, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt DATETIME NOT NULL,
      UNIQUE(orderId, idempotencyKey)
    );
    CREATE TABLE IF NOT EXISTS ShipmentItem (
      "batchId" TEXT,
      "batchNumber" TEXT,
      "batchAllocations" TEXT NOT NULL DEFAULT '[]',
      id TEXT PRIMARY KEY, shipmentId TEXT NOT NULL, orderItemId TEXT NOT NULL, quantity INTEGER NOT NULL,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(shipmentId, orderItemId)
    );
    CREATE TABLE IF NOT EXISTS OrderEvent (
      id TEXT PRIMARY KEY, orderId TEXT NOT NULL, type TEXT NOT NULL, actorId TEXT, actorEmail TEXT,
      message TEXT, metadata TEXT, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS InventoryAccount (
      "stockMode" TEXT NOT NULL DEFAULT 'supplier_sync',
      "supplierStatus" TEXT NOT NULL DEFAULT 'in_stock',
      "supplierQuantity" INTEGER,
      "supplierLeadTime" TEXT,
      "supplierSyncedAt" DATETIME,
      "supplierSyncSource" TEXT,
      "supplierStatusLocked" BOOLEAN NOT NULL DEFAULT false,
      id TEXT PRIMARY KEY, productId TEXT NOT NULL, variantId TEXT,
      actualQuantity INTEGER NOT NULL DEFAULT 0, availableQuantity INTEGER NOT NULL DEFAULT 0,
      reservedQuantity INTEGER NOT NULL DEFAULT 0, shippedQuantity INTEGER NOT NULL DEFAULT 0,
      inboundQuantity INTEGER NOT NULL DEFAULT 0, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL, UNIQUE(productId, variantId)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS "InventoryAccount_productId_null_variant_key" ON "InventoryAccount"("productId") WHERE "variantId" IS NULL;
    CREATE TABLE IF NOT EXISTS InventoryBatch (
      "status" TEXT NOT NULL DEFAULT 'active',
      "receiptType" TEXT NOT NULL DEFAULT 'purchase',
      "supplierRef" TEXT,
      id TEXT PRIMARY KEY, inventoryAccountId TEXT NOT NULL, batchNumber TEXT NOT NULL,
      quantity INTEGER NOT NULL, reservedQuantity INTEGER NOT NULL DEFAULT 0, expiryDate DATETIME,
      receivedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL, UNIQUE(inventoryAccountId, batchNumber)
    );
    CREATE TABLE IF NOT EXISTS InventoryReservation (
      "supplierBackorderQty" INTEGER NOT NULL DEFAULT 0,
      id TEXT PRIMARY KEY, inventoryAccountId TEXT NOT NULL, orderId TEXT NOT NULL, orderItemId TEXT UNIQUE NOT NULL REFERENCES OrderItem(id) ON DELETE CASCADE,
      quantity INTEGER NOT NULL, fulfilledQuantity INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active',
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt DATETIME NOT NULL
    );
    CREATE TABLE IF NOT EXISTS InventoryTransaction (
      id TEXT PRIMARY KEY, inventoryAccountId TEXT NOT NULL, batchId TEXT, reservationId TEXT, orderId TEXT,
      type TEXT NOT NULL, quantity INTEGER NOT NULL, reason TEXT NOT NULL, actorId TEXT,
      actualBefore INTEGER NOT NULL, actualAfter INTEGER NOT NULL, availableBefore INTEGER NOT NULL,
      availableAfter INTEGER NOT NULL, reservedBefore INTEGER NOT NULL, reservedAfter INTEGER NOT NULL,
      inboundBefore INTEGER NOT NULL, inboundAfter INTEGER NOT NULL, shippedBefore INTEGER NOT NULL,
      shippedAfter INTEGER NOT NULL, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS InventoryReservationBatch (
      id TEXT PRIMARY KEY, reservationId TEXT NOT NULL REFERENCES InventoryReservation(id) ON DELETE CASCADE, batchId TEXT NOT NULL,
      quantity INTEGER NOT NULL, fulfilledQuantity INTEGER NOT NULL DEFAULT 0,
      UNIQUE(reservationId, batchId)
    );
    CREATE TABLE IF NOT EXISTS CreditAccount (
      id TEXT PRIMARY KEY, userId TEXT UNIQUE NOT NULL, baseLimit REAL NOT NULL, overrideLimit REAL,
      temporaryLimit REAL NOT NULL DEFAULT 0, temporaryUntil DATETIME, usedAmount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active', statusSource TEXT NOT NULL DEFAULT 'system',
      paymentTermDays INTEGER NOT NULL DEFAULT 30,
      manuallyUnlockedAt DATETIME, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt DATETIME NOT NULL
    );
    CREATE TABLE IF NOT EXISTS CreditTransaction (
      id TEXT PRIMARY KEY, userId TEXT NOT NULL, orderId TEXT, type TEXT NOT NULL, amount REAL NOT NULL,
      balanceAfter REAL NOT NULL, reason TEXT, actorId TEXT, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS AccountReceivable (
      id TEXT PRIMARY KEY, orderId TEXT UNIQUE NOT NULL, userId TEXT NOT NULL, amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'open', confirmedAt DATETIME NOT NULL, termStartedAt DATETIME, dueAt DATETIME,
      paymentTermDaysSnapshot INTEGER NOT NULL DEFAULT 30, paidAt DATETIME,
      lastReminderAt DATETIME, reminderCount INTEGER NOT NULL DEFAULT 0,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt DATETIME NOT NULL
    );
    CREATE TABLE IF NOT EXISTS UserTierHistory (
      id TEXT PRIMARY KEY, userId TEXT NOT NULL, fromTier TEXT, toTier TEXT NOT NULL, rollingSpend REAL NOT NULL,
      actorId TEXT, calculationFrom DATETIME NOT NULL, calculationTo DATETIME NOT NULL, reason TEXT NOT NULL,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS SystemSettings (
      id INTEGER PRIMARY KEY,
      pointsPerYuan REAL NOT NULL DEFAULT 1.0,
      pointsPerYuanActive INTEGER NOT NULL DEFAULT 1,
      organizationCreationEnabled INTEGER NOT NULL DEFAULT 0,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL
    );
    CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      pending_name TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      owner_user_id TEXT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS organization_members (
      id TEXT PRIMARY KEY, organization_id TEXT NOT NULL, user_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending', pending_role_key TEXT, joined_at DATETIME,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (organization_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS organization_creation_grants (
      id TEXT PRIMARY KEY,
      user_id TEXT UNIQUE NOT NULL,
      granted_by_user_id TEXT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS organization_approval_requests (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      member_id TEXT,
      requester_user_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      payload TEXT NOT NULL DEFAULT '{}',
      reviewed_by_user_id TEXT,
      reviewed_at DATETIME,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS MfaChallenge (
      id TEXT PRIMARY KEY, userId TEXT NOT NULL, challengeHash TEXT NOT NULL UNIQUE,
      purpose TEXT NOT NULL, provider TEXT NOT NULL, expiresAt DATETIME NOT NULL,
      attemptCount INTEGER NOT NULL DEFAULT 0, consumedAt DATETIME, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS WechatMiniLoginChallenge (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'pending',
      providerAccountId TEXT,
      userId TEXT,
      sessionVersion INTEGER NOT NULL DEFAULT 0,
      loginToken TEXT UNIQUE,
      browserSecretHash TEXT,
      oauthName TEXT,
      oauthImage TEXT,
      oauthSex INTEGER,
      expiresAt DATETIME NOT NULL,
      completedAt DATETIME,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL
    );
    CREATE TABLE IF NOT EXISTS _rate_limits (
      ip TEXT NOT NULL,
      window_start INTEGER NOT NULL,
      request_count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (ip, window_start)
    );
    CREATE TABLE IF NOT EXISTS Coupon (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      threshold REAL NOT NULL DEFAULT 0,
      discount REAL NOT NULL,
      stackable INTEGER NOT NULL DEFAULT 0,
      requiresApproval INTEGER NOT NULL DEFAULT 0,
      approvalStatus TEXT NOT NULL DEFAULT 'auto',
      approvedBy TEXT,
      approvedAt DATETIME,
      validFrom DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      validUntil DATETIME,
      maxUses INTEGER NOT NULL DEFAULT 0,
      usedCount INTEGER NOT NULL DEFAULT 0,
      description TEXT,
      createdBy TEXT,
      scopeType TEXT NOT NULL DEFAULT 'all',
      scopeTargets TEXT NOT NULL DEFAULT '[]',
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL
    );
    CREATE TABLE IF NOT EXISTS CouponInstance (
      id TEXT PRIMARY KEY,
      couponId TEXT NOT NULL,
      userId TEXT,
      code TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      issueApprovalStatus TEXT NOT NULL DEFAULT 'auto',
      issuedBy TEXT,
      approvedBy TEXT,
      approvedAt DATETIME,
      redeemedOrderId TEXT,
      redeemedAt DATETIME,
      expiresAt DATETIME,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL,
      FOREIGN KEY (couponId) REFERENCES Coupon (id) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX IF NOT EXISTS CouponInstance_code_key ON CouponInstance(code);
    CREATE INDEX IF NOT EXISTS Coupon_type_approvalStatus_idx ON Coupon(type, approvalStatus);
    CREATE INDEX IF NOT EXISTS Coupon_validUntil_idx ON Coupon(validUntil);
    CREATE INDEX IF NOT EXISTS CouponInstance_userId_status_idx ON CouponInstance(userId, status);
    CREATE INDEX IF NOT EXISTS CouponInstance_code_idx ON CouponInstance(code);
    CREATE INDEX IF NOT EXISTS CouponInstance_couponId_idx ON CouponInstance(couponId);
    CREATE INDEX IF NOT EXISTS CouponInstance_redeemedOrderId_idx ON CouponInstance(redeemedOrderId);
    CREATE INDEX IF NOT EXISTS "Product_catalog_lower_idx" ON "Product"(LOWER("catalogNumber")) WHERE "deletedAt" IS NULL;
    CREATE INDEX IF NOT EXISTS "Product_brand_catalog_lower_idx" ON "Product"("brand", LOWER("catalogNumber")) WHERE "deletedAt" IS NULL;
    CREATE INDEX IF NOT EXISTS "ProductVariant_catalog_lower_idx" ON "ProductVariant"(LOWER("catalogNumber"));
  `);
  if (!_db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='PricingAdjustmentPlan'").get()) {
    _db.exec(readFileSync('prisma/migrations/20261212130000_add_pricing_adjustment_batches/migration.sql', 'utf8'));
  }
  ensureColumn(_db, 'Coupon', 'scopeType', `scopeType TEXT NOT NULL DEFAULT 'all'`);
  ensureColumn(_db, 'Coupon', 'scopeTargets', `scopeTargets TEXT NOT NULL DEFAULT '[]'`);
  ensureColumn(_db, 'Order', 'pointsRefundedCash', 'pointsRefundedCash REAL NOT NULL DEFAULT 0');
  ensureColumn(_db, 'Order', 'inquiry_order_seq', 'inquiry_order_seq INTEGER');
  _db.exec('CREATE UNIQUE INDEX IF NOT EXISTS Order_inquiryId_inquiryOrderSeq_key ON "Order"(inquiryId, inquiry_order_seq)');
  ensureColumn(_db, 'PointsRedemption', 'pointsReturned', 'pointsReturned INTEGER NOT NULL DEFAULT 0');
  if (!_db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='PurchaseOrder'").get()) {
    _db.exec(readFileSync(resolve('prisma/migrations/20261122010000_purchase_orders/migration.sql'), 'utf8'));
  }
  if (!_db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='PurchaseReplacementLine'").get()) {
    _db.exec(readFileSync(resolve('prisma/migrations/20261122020000_purchase_replacement_lines/migration.sql'), 'utf8'));
  }
  if (!_db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='FulfillmentParcel'").get()) {
    _db.exec(readFileSync(resolve('prisma/migrations/20261123010000_fulfillment_parcels/migration.sql'), 'utf8'));
  }
  if (!_db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='FulfillmentLineResolution'").get()) {
    _db.exec(readFileSync(resolve('prisma/migrations/20261123020000_fulfillment_resolutions/migration.sql'), 'utf8'));
  }
  if (!_db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='CustomerCashPosting'").get()) {
    _db.exec(readFileSync(resolve('prisma/migrations/20261123030000_finance_settlement/migration.sql'), 'utf8'));
  }
  if (!_db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='AfterSaleCase'").get()) {
    _db.exec(readFileSync(resolve('prisma/migrations/20261123040000_after_sales/migration.sql'), 'utf8'));
  }
  const fulfillmentLineColumns = _db.pragma('table_info(FulfillmentParcelLine)') as { name: string }[];
  if (!fulfillmentLineColumns.some(column=>column.name==='afterSaleApprovalId')) {
    _db.exec(readFileSync(resolve('prisma/migrations/20261123050000_after_sale_exchange_source/migration.sql'), 'utf8'));
  }
  if (!_db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ShipmentTracking'").get()) {
    _db.exec(readFileSync(resolve('prisma/migrations/20261218160000_add_sf_express_logistics_tracking/migration.sql'), 'utf8'));
  }
  const sfApiLogColumns = _db.pragma('table_info(SfApiLog)') as { name: string }[];
  if (!sfApiLogColumns.some((column) => column.name === 'carrierCode')) {
    _db.exec(readFileSync(resolve('prisma/migrations/20261218231500_add_carrier_code_to_sf_api_log/migration.sql'), 'utf8'));
  }
  if (!_db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='SupportConversation'").get()) {
    _db.exec(readFileSync(resolve('prisma/migrations/20261219000000_add_storefront_support_chat/migration.sql'), 'utf8'));
  }
  if (!_db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='EmailDeliveryLog'").get()) {
    _db.exec(readFileSync(resolve('prisma/migrations/20261231200000_add_email_delivery_log/migration.sql'), 'utf8'));
  }
  return _db;
}

function ensureColumn(db: Database.Database, table: string, column: string, definition: string) {
  const columns = db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{ name: string }>;
  if (columns.some((item) => item.name === column)) return;
  db.exec(`ALTER TABLE "${table}" ADD COLUMN ${definition}`);
}

export function closeTestDb(): void {
  if (_db) {
    _db.close();
    _db = null;
  }
}

export function seedUserWithPassword(db: Database.Database, user: {
  id: string;
  email: string;
  passwordHash: string;
  name?: string;
  role?: string;
}) {
  db.prepare(`
    INSERT INTO User (id, name, email, password, role, points, tier, emailVerified, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, 0, 'tier-2', datetime('now'), datetime('now'), datetime('now'))
  `).run(
    user.id,
    user.name ?? 'Test User',
    user.email,
    user.passwordHash,
    user.role ?? 'customer',
  );
}

export function seedUser(db: Database.Database, user: {
  id: string;
  email: string;
  name?: string;
  role?: string;
  points?: number;
  tier?: string;
  phone?: string | null;
  phoneVerifiedAt?: string | null;
  institution?: string | null;
  department?: string | null;
  institutionType?: string | null;
  institutionName?: string | null;
  institutionUnit?: string | null;
  institutionFacility?: string | null;
  school?: string | null;
  college?: string | null;
  major?: string | null;
  building?: string | null;
  piLab?: string | null;
  affiliatedLab?: string | null;
  emailVerified?: string | null;
}) {
  db.prepare(`
    INSERT INTO User (
      id, name, email, role, points, tier, phone, phoneVerifiedAt,
      institution, department, institutionType, institutionName, institutionUnit, institutionFacility,
      school, college, major, building, piLab, affiliatedLab, emailVerified,
      createdAt, updatedAt
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
  `).run(
    user.id,
    user.name ?? 'Test User',
    user.email,
    user.role ?? 'customer',
    user.points ?? 0,
    user.tier ?? 'standard',
    user.phone ?? null,
    user.phoneVerifiedAt ?? null,
    user.institution ?? null,
    user.department ?? null,
    user.institutionType ?? null,
    user.institutionName ?? null,
    user.institutionUnit ?? null,
    user.institutionFacility ?? null,
    user.school ?? null,
    user.college ?? null,
    user.major ?? null,
    user.building ?? null,
    user.piLab ?? null,
    user.affiliatedLab ?? null,
    user.emailVerified === undefined ? new Date().toISOString() : user.emailVerified,
  );
}

export function seedAdmin(db: Database.Database, id = 'admin_test_id', email = 'admin@test.com') {
  seedUser(db, { id, email, name: 'Admin', role: 'admin' });
  db.prepare(`INSERT OR IGNORE INTO AdminRole (id, key, name, description, updatedAt) VALUES ('role_super_admin', 'super_admin', '超级管理员', '全部管理能力', datetime('now'))`).run();
  const permissionKeys = [
    'admin.access', 'products.read', 'products.write', 'pricing.read', 'pricing.write', 'inventory.read', 'inventory.write',
    'inquiries.read', 'inquiries.write', 'orders.read', 'orders.write', 'customers.read', 'customers.write',
    'content.read', 'content.write', 'points.read', 'points.write', 'finance.read', 'finance.write', 'roles.manage', 'audit.read',
    'tasks.read', 'tasks.manage',
  ];
  const insertPermission = db.prepare('INSERT OR IGNORE INTO AdminPermission (id, key, resource, action, name) VALUES (?, ?, ?, ?, ?)');
  const insertRolePermission = db.prepare('INSERT OR IGNORE INTO AdminRolePermission (roleId, permissionId) VALUES (?, ?)');
  for (const key of permissionKeys) {
    const permissionId = `perm_${key.replace('.', '_')}`;
    const [resource, action] = key.split('.');
    insertPermission.run(permissionId, key, resource, action, key);
    insertRolePermission.run('role_super_admin', permissionId);
  }
  db.prepare('INSERT OR IGNORE INTO AdminUserRole (userId, roleId) VALUES (?, ?)').run(id, 'role_super_admin');
}

export function clearAllTables(db: Database.Database) {
  // 清表顺序：先子表后父表（外键依赖）
  db.exec(`
    DELETE FROM SupportMessage;
    DELETE FROM SupportConversation;
    DELETE FROM EmailDeliveryLog;
    DELETE FROM UserInvitation;
    DELETE FROM KycCaptureSession;
    DELETE FROM KycSubmission;
    DELETE FROM FinanceEvent;
    DELETE FROM FinanceInvoiceAllocation;
    DELETE FROM FinanceInvoice;
    DELETE FROM FinanceInvoicePlan;
    DELETE FROM CustomerCashPosting;
    UPDATE AfterSaleCase SET shortfallId=NULL;
    DELETE FROM FulfillmentLineResolution;
    DELETE FROM FulfillmentParcelLine WHERE sourceReceiptId IS NOT NULL;
    DELETE FROM FulfillmentReceipt;
    DELETE FROM FulfillmentEvent;
    DELETE FROM FulfillmentParcelLine;
    DELETE FROM AfterSaleEvent;
    DELETE FROM AfterSaleCase;
    DELETE FROM ShipmentTrackingNode;
    DELETE FROM ShipmentTracking;
    DELETE FROM SfApiLog;
    DELETE FROM FulfillmentParcel;
    DELETE FROM PurchaseReplacementLine;
    DELETE FROM PurchaseActivity;
    DELETE FROM PurchaseRequirement;
    DELETE FROM PurchaseOrder;
    DELETE FROM PricingAdjustmentItem;
    DELETE FROM PricingAdjustmentBatch;
    DELETE FROM PricingAdjustmentPlanItem;
    DELETE FROM PricingAdjustmentPlan;
    DELETE FROM CouponInstance;
    DELETE FROM Coupon;
    DELETE FROM MfaChallenge;
    DELETE FROM WechatMiniLoginChallenge;
    DELETE FROM AuditLog;
    DELETE FROM BackgroundTask;
    DELETE FROM TransientEntry;
    DELETE FROM AdminUserRole;
    DELETE FROM AdminMfaSetting;
    DELETE FROM AdminRolePermission;
    DELETE FROM AdminPermission;
    DELETE FROM AdminRole;
    DELETE FROM Account;
    DELETE FROM VerificationToken;
    DELETE FROM PointsRedemption;
    DELETE FROM PointsTopup;
    DELETE FROM GroupPointsLog;
    DELETE FROM ResearchGroupMember;
    DELETE FROM ResearchGroup;
    DELETE FROM PointsLog;
    DELETE FROM ShipmentItem;
    DELETE FROM Shipment;
    DELETE FROM InventoryTransaction;
    DELETE FROM InventoryReservationBatch;
    DELETE FROM InventoryReservation;
    DELETE FROM InventoryBatch;
    DELETE FROM InventoryAccount;
    DELETE FROM OrderEvent;
    DELETE FROM OrderAdjustment;
    DELETE FROM OrderAddressSnapshot;
    DELETE FROM OrderStatusHistory;
    DELETE FROM OrderItem;
    DELETE FROM PaymentAttempt;
    DELETE FROM CreditTransaction;
    DELETE FROM AccountReceivable;
    DELETE FROM UserTierHistory;
    DELETE FROM CreditAccount;
    DELETE FROM InquiryFeedback;
    DELETE FROM QuoteConfirmation;
    DELETE FROM QuoteItem;
    DELETE FROM Quote;
    DELETE FROM InquiryItem;
    DELETE FROM ProductDocument;
    DELETE FROM PromotionProduct;
    DELETE FROM Promotion;
    DELETE FROM ProductPrice;
    DELETE FROM ProductPriceBreak;
    DELETE FROM ProductAttribute;
    DELETE FROM ProductVariant;
    DELETE FROM ProductImage;
    DELETE FROM Product;
    DELETE FROM ProductCategory;
    DELETE FROM BusinessLetterContact;
    DELETE FROM SupplierBrandAgreement;
    DELETE FROM Supplier;
    DELETE FROM Brand;
    DELETE FROM "Order";
    DELETE FROM Inquiry;
    DELETE FROM organization_approval_requests;
    DELETE FROM organization_members;
    DELETE FROM organizations;
    DELETE FROM Cart;
    DELETE FROM InvoiceProfile;
    DELETE FROM Address;
    DELETE FROM NotificationReceipt;
    DELETE FROM Notification;
    DELETE FROM Session;
    DELETE FROM recovery_codes;
    DELETE FROM MfaRecoveryCode;
    DELETE FROM user_sessions;
    DELETE FROM user_devices;
    DELETE FROM DiscountTemplate;
    DELETE FROM PointsProduct;
    DELETE FROM User;
    DELETE FROM _rate_limits;
  `);
}
