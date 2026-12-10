import { PrismaClient } from "@prisma/client";
import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import {
  hashPassword,
  generateRandomCode,
} from "../utils/crypto.js";
import { sendFast2SmsOtp } from "./fast2smsService.js";
import {
  normalizeEmail,
  cleanPhone,
  isValidIndianPhone,
  isValidAadhaar,
  isValidPassword,
} from "../utils/validators.js";

export const prisma = new PrismaClient();
const LOGIN_OTP_LIFETIME_MS = 5 * 60 * 1000;
const LOGIN_OTP_RESEND_DELAY_MS = 60 * 1000;
const LOGIN_OTP_MAX_ATTEMPTS = 5;

const hashLoginOtp = (mobile, otp, purpose) =>
  createHmac(
    "sha256",
    process.env.OTP_HASH_SECRET ||
      `${process.env.SESSION_SECRET || "development-session"}:${process.env.JWT_SECRET || "development-jwt"}`,
  )
    .update(`${purpose}:${mobile}:${otp}`)
    .digest("hex");

const authError = (message, status) => {
  const error = new Error(message);
  error.status = status;
  return error;
};
const ADDRESS_FIELDS = [
  "houseNumber",
  "building",
  "street",
  "area",
  "landmark",
  "village",
  "city",
  "district",
  "state",
  "pinCode",
];
const REQUIRED_ADDRESS_FIELDS = [
  "houseNumber",
  "street",
  "area",
  "city",
  "district",
  "state",
  "pinCode",
];
const ADDRESS_MAX_LENGTHS = {
  houseNumber: 100,
  building: 100,
  street: 255,
  area: 100,
  landmark: 100,
  village: 100,
  city: 100,
  district: 100,
  state: 100,
};

const normalizeAddress = (address) => {
  if (!address || typeof address !== "object" || Array.isArray(address)) {
    throw new Error("Complete your delivery address");
  }
  const normalized = {};
  for (const field of ADDRESS_FIELDS) {
    const value = address[field];
    if (value != null && typeof value !== "string") {
      throw new Error(`Enter a valid ${field}`);
    }
    normalized[field] = value?.trim() || null;
  }
  if (address.isDefault != null && typeof address.isDefault !== "boolean") {
    throw new Error("isDefault must be a boolean");
  }
  normalized.isDefault = address.isDefault === true;
  for (const field of REQUIRED_ADDRESS_FIELDS) {
    if (!normalized[field]) throw new Error(`${field} is required`);
  }
  for (const [field, maxLength] of Object.entries(ADDRESS_MAX_LENGTHS)) {
    if (normalized[field]?.length > maxLength) {
      throw new Error(`${field} must be ${maxLength} characters or fewer`);
    }
  }
  if (!/^\d{6}$/.test(normalized.pinCode)) {
    throw new Error("Enter a valid 6-digit PIN code");
  }
  return normalized;
};

const getRegistrationDetails = async (database, mobile, referredByCode) => {
  if (referredByCode != null && typeof referredByCode !== "string") {
    throw authError("Enter a valid referral code", 400);
  }
  const normalizedReferralCode = referredByCode?.trim().toUpperCase() || null;
  if (normalizedReferralCode && normalizedReferralCode.length > 50) {
    throw authError("Referral codes must be 50 characters or fewer", 400);
  }
  const referrer = normalizedReferralCode
    ? await database.profile.findUnique({
        where: { referralCode: normalizedReferralCode },
        select: { userId: true },
      })
    : null;
  if (normalizedReferralCode && !referrer) {
    throw authError("Referral code was not found", 400);
  }
  if (await database.user.findUnique({ where: { mobile } })) {
    throw authError("Mobile number already registered", 409);
  }
  return { normalizedReferralCode, referrer };
};

const createRegisteredUser = async (
  transaction,
  mobile,
  passwordHash,
  referredByCode,
  mobileVerified = false,
) => {
  const { normalizedReferralCode, referrer } = await getRegistrationDetails(
    transaction,
    mobile,
    referredByCode,
  );
  const user = await transaction.user.create({
    data: {
      mobile,
      passwordHash,
      mobileVerified,
      profile: {
        create: {
          fullName: "",
          referralCode: `ARAINA-${generateRandomCode(6)}`,
          referredByCode: normalizedReferralCode,
        },
      },
    },
    include: { profile: true },
  });
  if (referrer) {
    await transaction.referral.create({
      data: {
        referrerUserId: referrer.userId,
        referredUserId: user.id,
        referralCodeUsed: normalizedReferralCode,
      },
    });
  }
  return user;
};

export const registerUser = async (mobile, password, referredByCode) => {
  const cleanedPhone = cleanPhone(mobile);
  if (!isValidIndianPhone(cleanedPhone)) {
    throw new Error("Invalid mobile number");
  }
  const passwordValidation = isValidPassword(password);
  if (!passwordValidation.isValid) {
    throw new Error("Password does not meet requirements");
  }

  const passwordHash = await hashPassword(password);
  const user = await prisma.$transaction((transaction) =>
    createRegisteredUser(
      transaction,
      cleanedPhone,
      passwordHash,
      referredByCode,
    ),
  );

  return {
    userId: user.id,
    mobile: user.mobile,
    referralCode: user.profile.referralCode,
  };
};

const normalizeOtpMobile = (mobile) => {
  if (typeof mobile !== "string" || !isValidIndianPhone(mobile)) {
    throw authError("Enter a valid 10-digit Indian mobile number.", 400);
  }
  return cleanPhone(mobile);
};

const issueOtp = async (mobile, purpose) => {
  const now = new Date();
  const existingOtp = await prisma.loginOtp.findUnique({ where: { mobile } });
  if (existingOtp && existingOtp.resendAvailableAt > now) {
    const seconds = Math.ceil(
      (existingOtp.resendAvailableAt.getTime() - now.getTime()) / 1000,
    );
    throw authError(
      `Please wait ${seconds} seconds before requesting another OTP.`,
      429,
    );
  }

  const otp = String(randomInt(100_000, 1_000_000));
  const expiresAt = new Date(now.getTime() + LOGIN_OTP_LIFETIME_MS);
  const resendAvailableAt = new Date(now.getTime() + LOGIN_OTP_RESEND_DELAY_MS);
  const otpHash = hashLoginOtp(mobile, otp, purpose);

  await prisma.loginOtp.upsert({
    where: { mobile },
    create: { mobile, purpose, otpHash, expiresAt, resendAvailableAt },
    update: { purpose, otpHash, expiresAt, resendAvailableAt, attempts: 0 },
  });

  try {
    await sendFast2SmsOtp(mobile, otp);
  } catch (error) {
    await prisma.loginOtp.deleteMany({
      where: { mobile, purpose, otpHash },
    });
    throw error;
  }

  return {
    resendAfterSeconds: LOGIN_OTP_RESEND_DELAY_MS / 1000,
    expiresInSeconds: LOGIN_OTP_LIFETIME_MS / 1000,
  };
};

export const requestLoginOtp = async (mobile) => {
  const cleanedPhone = normalizeOtpMobile(mobile);
  const user = await prisma.user.findUnique({
    where: { mobile: cleanedPhone },
    select: { id: true, status: true },
  });

  if (!user || user.status !== "active") {
    throw authError("No active account found for this mobile number.", 401);
  }
  return issueOtp(cleanedPhone, "login");
};

export const requestRegistrationOtp = async (mobile) => {
  const cleanedPhone = normalizeOtpMobile(mobile);
  const existingUser = await prisma.user.findUnique({
    where: { mobile: cleanedPhone },
    select: { id: true },
  });
  if (existingUser) {
    throw authError("Mobile number already registered. Please sign in instead.", 409);
  }
  return issueOtp(cleanedPhone, "register");
};

const getPendingOtp = async (mobile, otp, purpose) => {
  const cleanedPhone = normalizeOtpMobile(mobile);
  if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
    throw authError("Enter a valid 6-digit OTP.", 400);
  }

  const loginOtp = await prisma.loginOtp.findUnique({
    where: { mobile: cleanedPhone },
  });
  if (!loginOtp || loginOtp.purpose !== purpose || loginOtp.expiresAt <= new Date()) {
    if (loginOtp?.purpose === purpose && loginOtp.expiresAt <= new Date()) {
      await prisma.loginOtp.deleteMany({
        where: { mobile: cleanedPhone, purpose },
      });
    }
    throw authError("OTP expired. Please request a new OTP.", 400);
  }
  if (loginOtp.attempts >= LOGIN_OTP_MAX_ATTEMPTS) {
    throw authError("Too many invalid OTP attempts. Request a new OTP.", 429);
  }

  const expectedHash = Buffer.from(loginOtp.otpHash, "hex");
  const submittedHash = Buffer.from(
    hashLoginOtp(cleanedPhone, otp, purpose),
    "hex",
  );
  if (!timingSafeEqual(expectedHash, submittedHash)) {
    const attempt = await prisma.loginOtp.updateMany({
      where: {
        mobile: cleanedPhone,
        purpose,
        otpHash: loginOtp.otpHash,
        attempts: { lt: LOGIN_OTP_MAX_ATTEMPTS },
      },
      data: { attempts: { increment: 1 } },
    });
    if (attempt.count === 0) {
      throw authError("Too many invalid OTP attempts. Request a new OTP.", 429);
    }
    throw authError("Invalid OTP", 401);
  }

  return { cleanedPhone, loginOtp };
};

const consumeOtp = async (transaction, mobile, purpose, otpHash) => {
  const consumed = await transaction.loginOtp.deleteMany({
    where: {
      mobile,
      purpose,
      otpHash,
      expiresAt: { gt: new Date() },
      attempts: { lt: LOGIN_OTP_MAX_ATTEMPTS },
    },
  });
  if (consumed.count !== 1) {
    throw authError("Invalid OTP", 401);
  }
};

export const verifyLoginOtp = async (mobile, otp) => {
  const { cleanedPhone, loginOtp } = await getPendingOtp(mobile, otp, "login");

  return prisma.$transaction(async (transaction) => {
    const account = await transaction.user.findUnique({
      where: { mobile: cleanedPhone },
      select: { id: true, status: true },
    });
    if (!account || account.status !== "active") {
      throw authError("Account is not active", 401);
    }

    await consumeOtp(transaction, cleanedPhone, "login", loginOtp.otpHash);

    const user = await transaction.user.update({
      where: { id: account.id },
      data: { mobileVerified: true },
      include: {
        profile: true,
        addresses: { where: { isDefault: true }, take: 1 },
      },
    });

    return {
      userId: user.id,
      mobile: user.mobile,
      mobileVerified: user.mobileVerified,
      profile: user.profile
        ? {
            fullName: user.profile.fullName,
            referralCode: user.profile.referralCode,
            address: user.addresses[0] || null,
          }
        : null,
    };
  });
};

export const verifyRegistrationOtp = async (mobile, otp, referredByCode) => {
  const { cleanedPhone, loginOtp } = await getPendingOtp(
    mobile,
    otp,
    "register",
  );
  const generatedPassword = `${randomBytes(32).toString("hex")}Aa1!`;
  const passwordHash = await hashPassword(generatedPassword);

  return prisma.$transaction(async (transaction) => {
    await consumeOtp(transaction, cleanedPhone, "register", loginOtp.otpHash);
    const user = await createRegisteredUser(
        transaction,
        cleanedPhone,
        passwordHash,
        referredByCode,
        true,
    );
    return { userId: user.id, mobile: user.mobile };
  });
};

export const requestOrderOtp = async (mobile) => {
  const cleanedPhone = normalizeOtpMobile(mobile);
  return issueOtp(cleanedPhone, "order");
};

export const verifyOrderOtp = async (mobile, otp) => {
  const { cleanedPhone, loginOtp } = await getPendingOtp(mobile, otp, "order");

  return prisma.$transaction(async (transaction) => {
    const account = await transaction.user.findUnique({
      where: { mobile: cleanedPhone },
      select: { id: true, mobile: true, status: true },
    });
    if (account && account.status !== "active") {
      throw authError("Account is not active", 401);
    }

    let passwordHash;
    if (!account) {
      const generatedPassword = `${randomBytes(32).toString("hex")}Aa1!`;
      passwordHash = await hashPassword(generatedPassword);
    }

    await consumeOtp(transaction, cleanedPhone, "order", loginOtp.otpHash);

    if (account) {
      const user = await transaction.user.update({
        where: { id: account.id },
        data: { mobileVerified: true },
        select: { id: true, mobile: true },
      });
      return { userId: user.id, mobile: user.mobile, isNewUser: false };
    }

    const user = await createRegisteredUser(
      transaction,
      cleanedPhone,
      passwordHash,
      null,
      true,
    );
    return { userId: user.id, mobile: user.mobile, isNewUser: true };
  });
};

/**
 * Get user by ID
 */
export const getUserById = async (userId) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      profile: true,
      addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] },
      aadhaarVerification: true,
      photos: { orderBy: { createdAt: "desc" } },
    },
  });

  if (!user) {
    throw new Error("User not found");
  }

  return {
    userId: user.id,
    email: user.email,
    mobile: user.mobile,
    role: user.role,
    mobileVerified: user.mobileVerified,
    status: user.status,
    createdAt: user.createdAt,
    profile: user.profile,
    addresses: user.addresses,
    address: user.addresses.find((address) => address.isDefault) || null,
    aadhaarVerification: user.aadhaarVerification
      ? {
          aadhaarLast4: user.aadhaarVerification.aadhaarLast4,
          verificationStatus: user.aadhaarVerification.verificationStatus,
          verifiedAt: user.aadhaarVerification.verifiedAt,
        }
      : null,
    photos: user.photos.map((photo) => ({
      id: photo.id,
      url: `/api/auth/profile/photos/${photo.id}`,
      verifiedAt: photo.verifiedAt,
      createdAt: photo.createdAt,
    })),
  };
};

/**
 * Initiate password reset
 */
export const initiatePasswordReset = async (email) => {
  const normalizedEmail = normalizeEmail(email);

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

  if (!user) {
    // Return success even if user doesn't exist (for security)
    return { email: normalizedEmail, tokenSent: true };
  }

  // Generate reset token
  const token = generateRandomCode(32);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      token,
      expiresAt,
    },
  });

  return { email: normalizedEmail, token, tokenSent: true };
};

/**
 * Verify password reset token
 */
export const verifyResetToken = async (token) => {
  const resetToken = await prisma.passwordResetToken.findUnique({
    where: { token },
  });

  if (!resetToken) {
    throw new Error("Invalid or expired token");
  }

  if (resetToken.expiresAt < new Date()) {
    throw new Error("Token has expired");
  }

  return { userId: resetToken.userId, valid: true };
};

/**
 * Reset password with token
 */
export const resetPassword = async (token, newPassword) => {
  // Verify token
  const resetToken = await prisma.passwordResetToken.findUnique({
    where: { token },
  });

  if (!resetToken) {
    throw new Error("Invalid or expired token");
  }

  if (resetToken.expiresAt < new Date()) {
    throw new Error("Token has expired");
  }

  // Validate new password
  const passwordValidation = isValidPassword(newPassword);
  if (!passwordValidation.isValid) {
    throw new Error("Password does not meet requirements");
  }

  // Hash new password
  const passwordHash = await hashPassword(newPassword);

  // Update user password
  await prisma.user.update({
    where: { id: resetToken.userId },
    data: { passwordHash },
  });

  // Delete the reset token
  await prisma.passwordResetToken.delete({
    where: { id: resetToken.id },
  });

  return { success: true, message: "Password reset successfully" };
};

/**
 * Update user profile
 */
export const updateUserProfile = async (userId, profileData) => {
  const { fullName, alternateMobile, referredByCode, address } = profileData;
  if (typeof fullName !== "string") {
    throw new Error("Enter a valid full name (2 to 255 characters)");
  }

  const normalizedFullName = fullName.trim();
  if (normalizedFullName.length < 2 || normalizedFullName.length > 255) {
    throw new Error("Enter a valid full name (2 to 255 characters)");
  }

  if (
    alternateMobile != null &&
    typeof alternateMobile !== "string"
  ) {
    throw new Error("Enter a valid 10-digit Indian alternate mobile number");
  }

  if (referredByCode != null && typeof referredByCode !== "string") {
    throw new Error("Enter a valid referral code");
  }

  const normalizedAddress = normalizeAddress(address);

  const cleanedAlternateMobile = alternateMobile?.trim()
    ? cleanPhone(alternateMobile)
    : null;
  const normalizedReferralCode = referredByCode?.trim().toUpperCase() || null;

  if (
    cleanedAlternateMobile &&
    !isValidIndianPhone(cleanedAlternateMobile)
  ) {
    throw new Error("Enter a valid 10-digit Indian alternate mobile number");
  }

  if (normalizedReferralCode && normalizedReferralCode.length > 50) {
    throw new Error("Referral codes must be 50 characters or fewer");
  }

  const existingProfile = await prisma.profile.findUnique({
    where: { userId },
    select: { referredByCode: true },
  });
  if (
    existingProfile?.referredByCode &&
    normalizedReferralCode !== existingProfile.referredByCode
  ) {
    throw new Error("A referral code cannot be changed after it is saved");
  }

  let referrerUserId = null;
  if (normalizedReferralCode) {
    const referrer = await prisma.profile.findUnique({
      where: { referralCode: normalizedReferralCode },
      select: { userId: true },
    });

    if (!referrer && existingProfile?.referredByCode !== normalizedReferralCode) {
      throw new Error("Referral code was not found");
    }

    if (referrer?.userId === userId) {
      throw new Error("You cannot use your own referral code");
    }
    referrerUserId = referrer?.userId || null;
  }

  const profile = await prisma.$transaction(async (transaction) => {
    const updatedProfile = await transaction.profile.update({
      where: { userId },
      data: {
        fullName: normalizedFullName,
        alternateMobile: cleanedAlternateMobile,
        referredByCode: normalizedReferralCode,
      },
    });
    if (referrerUserId) {
      const referral = await transaction.referral.findUnique({
        where: {
          referrerUserId_referredUserId: {
            referrerUserId,
            referredUserId: userId,
          },
        },
        select: { id: true, status: true },
      });
      if (!referral) {
        await transaction.referral.create({
          data: {
            referrerUserId,
            referredUserId: userId,
            referralCodeUsed: normalizedReferralCode,
            status: "completed",
            completedAt: new Date(),
          },
        });
      } else if (referral.status !== "completed") {
        await transaction.referral.update({
          where: { id: referral.id },
          data: { status: "completed", completedAt: new Date() },
        });
      }
      await issueReferralCoupons(transaction, referrerUserId);
    }
    const existingAddress = await transaction.address.findFirst({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      select: { id: true },
    });
    const addressData = {
      ...normalizedAddress,
      country: "India",
      isDefault: true,
    };

    if (existingAddress) {
      await transaction.address.update({
        where: { id: existingAddress.id },
        data: addressData,
      });
    } else {
      await transaction.address.create({
        data: { ...addressData, userId },
      });
    }

    return updatedProfile;
  });

  return {
    ...profile,
    address: await prisma.address.findFirst({
      where: { userId, isDefault: true },
    }),
  };
};

export const createUserAddress = async (userId, address) => {
  const data = normalizeAddress(address);
  return prisma.$transaction(async (transaction) => {
    const count = await transaction.address.count({ where: { userId } });
    if (data.isDefault) {
      await transaction.address.updateMany({
        where: { userId },
        data: { isDefault: false },
      });
    }
    return transaction.address.create({
      data: {
        ...data,
        country: "India",
        userId,
        isDefault: data.isDefault || count === 0,
      },
    });
  });
};

export const updateUserAddress = async (userId, addressId, address) => {
  const data = normalizeAddress(address);
  return prisma.$transaction(async (transaction) => {
    const existing = await transaction.address.findFirst({
      where: { id: addressId, userId },
      select: { id: true, isDefault: true },
    });
    if (!existing) throw new Error("Address not found");
    if (data.isDefault) {
      await transaction.address.updateMany({
        where: { userId },
        data: { isDefault: false },
      });
    }
    return transaction.address.update({
      where: { id: existing.id },
      data: {
        ...data,
        country: "India",
        isDefault: data.isDefault || existing.isDefault,
      },
    });
  });
};

export const setDefaultUserAddress = async (userId, addressId) =>
  prisma.$transaction(async (transaction) => {
    const address = await transaction.address.findFirst({
      where: { id: addressId, userId },
      select: { id: true },
    });
    if (!address) throw new Error("Address not found");
    await transaction.address.updateMany({
      where: { userId },
      data: { isDefault: false },
    });
    return transaction.address.update({
      where: { id: address.id },
      data: { isDefault: true },
    });
  });

export const deleteUserAddress = async (userId, addressId) =>
  prisma.$transaction(async (transaction) => {
    const address = await transaction.address.findFirst({
      where: { id: addressId, userId },
      select: { id: true, isDefault: true },
    });
    if (!address) throw new Error("Address not found");
    await transaction.address.delete({ where: { id: address.id } });
    if (address.isDefault) {
      const replacement = await transaction.address.findFirst({
        where: { userId },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      });
      if (replacement) {
        await transaction.address.update({
          where: { id: replacement.id },
          data: { isDefault: true },
        });
      }
    }
  });

const REFERRALS_REQUIRED_FOR_COUPON = 2;
const REFERRAL_ORDER_MINIMUM = 3000;
const REFERRAL_COUPON_VALUE = 400;

const getReferralCouponCode = (referrerUserId, milestone) =>
  `REF-${createHash("sha256")
    .update(`${referrerUserId}:${milestone}`)
    .digest("hex")
    .slice(0, 16)
    .toUpperCase()}`;

const issueReferralCoupons = async (transaction, referrerUserId) => {
  const referrals = await transaction.referral.findMany({
    where: { referrerUserId, status: "completed" },
    select: { referredUserId: true },
  });
  const referredUserIds = referrals.map(({ referredUserId }) => referredUserId);
  const qualifyingOrders = referredUserIds.length
    ? await transaction.order.findMany({
        where: {
          userId: { in: referredUserIds },
          paymentStatus: "success",
          total: { gte: REFERRAL_ORDER_MINIMUM },
        },
        select: { userId: true },
        distinct: ["userId"],
      })
    : [];
  const qualifiedReferredUserIds = new Set(
    qualifyingOrders.map(({ userId }) => userId),
  );
  const qualifiedReferrals = referrals.filter(({ referredUserId }) =>
    qualifiedReferredUserIds.has(referredUserId),
  ).length;
  const qualifyingOrder = await transaction.order.findFirst({
    where: {
      userId: referrerUserId,
      paymentStatus: "success",
      total: { gte: REFERRAL_ORDER_MINIMUM },
    },
    select: { id: true },
  });
  const earnedCoupons = qualifyingOrder
    ? Math.floor(qualifiedReferrals / REFERRALS_REQUIRED_FOR_COUPON)
    : 0;
  const earnedCouponCodes = Array.from({ length: earnedCoupons }, (_, index) =>
    getReferralCouponCode(referrerUserId, index + 1),
  );

  if (earnedCouponCodes.length) {
    await transaction.coupon.createMany({
      data: earnedCouponCodes.map((code) => ({
        userId: referrerUserId,
        code,
        discountType: "flat",
        discountValue: REFERRAL_COUPON_VALUE,
        source: "referral",
      })),
      skipDuplicates: true,
    });
    await transaction.coupon.updateMany({
      where: {
        userId: referrerUserId,
        code: { in: earnedCouponCodes },
        source: "referral",
        status: { in: ["available", "expired"] },
        orderId: null,
        usedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      data: {
        status: "available",
        discountType: "flat",
        discountValue: REFERRAL_COUPON_VALUE,
      },
    });
  }

  await transaction.coupon.updateMany({
    where: {
      userId: referrerUserId,
      source: "referral",
      status: "available",
      orderId: null,
      ...(earnedCouponCodes.length
        ? { code: { notIn: earnedCouponCodes } }
        : {}),
    },
    data: { status: "expired" },
  });

  return {
    hasQualifyingOrder: Boolean(qualifyingOrder),
    qualifiedReferrals,
    qualifiedReferredUserIds,
  };
};

export const refreshReferralCouponsForOrder = async (userId) => {
  const referral = await prisma.referral.findFirst({
    where: { referredUserId: userId },
    select: { referrerUserId: true },
  });
  await issueReferralCoupons(prisma, userId);
  if (referral) {
    await issueReferralCoupons(prisma, referral.referrerUserId);
  }
};

/**
 * Get user's referral info
 */
export const getUserReferralInfo = async (userId) => {
  const {
    hasQualifyingOrder,
    qualifiedReferrals,
    qualifiedReferredUserIds,
  } = await issueReferralCoupons(prisma, userId);
  const profile = await prisma.profile.findUnique({
    where: { userId },
  });

  if (!profile) {
    throw new Error("User profile not found");
  }

  const referrals = await prisma.referral.findMany({
    where: {
      referrerUserId: userId,
    },
    include: {
      referred: { select: { profile: { select: { fullName: true } } } },
    },
    orderBy: { createdAt: "desc" },
  });

  const receivedReferral = await prisma.referral.findFirst({
    where: { referredUserId: userId },
    select: { referralCodeUsed: true, status: true, createdAt: true },
  });

  const coupons = await prisma.coupon.findMany({
    where: {
      userId,
      status: "available",
      orderId: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    },
  });

  const completedReferrals = referrals.filter(
    (referral) => referral.status === "completed",
  ).length;
  const referralsInCurrentMilestone =
    qualifiedReferrals % REFERRALS_REQUIRED_FOR_COUPON;
  let referralsToNextCoupon =
    REFERRALS_REQUIRED_FOR_COUPON - referralsInCurrentMilestone;
  if (
    referralsInCurrentMilestone === 0 &&
    qualifiedReferrals > 0 &&
    !hasQualifyingOrder
  ) {
    referralsToNextCoupon = 0;
  }

  return {
    referralCode: profile.referralCode,
    totalReferrals: referrals.length,
    completedReferrals,
    qualifiedReferrals,
    hasQualifyingOrder,
    referralsToNextCoupon,
    availableCoupons: coupons.length,
    receivedReferral,
    referrals: referrals.map((referral) => ({
      id: referral.id,
      name: referral.referred.profile?.fullName || "Araina member",
      status: referral.status,
      createdAt: referral.createdAt,
      completedAt: referral.completedAt,
      qualifyingOrderCompleted: qualifiedReferredUserIds.has(
        referral.referredUserId,
      ),
    })),
  };
};

const pendingAadhaarOtps = new Map();

export const requestAadhaarOtp = async (userId, aadhaar) => {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.AADHAAR_PROVIDER !== "mock"
  ) {
    throw new Error(
      "Aadhaar verification is unavailable until an authorized production provider is configured",
    );
  }
  if (typeof aadhaar !== "string" || !isValidAadhaar(aadhaar.replace(/\D/g, ""))) {
    throw new Error("Enter a valid 12-digit Aadhaar number");
  }

  const digits = aadhaar.replace(/\D/g, "");
  const requestedAt = new Date();
  const otp = "123456";
  const existingRequest = pendingAadhaarOtps.get(userId);
  if (existingRequest && Date.now() - existingRequest.requestedAt < 60_000) {
    throw new Error("Please wait one minute before requesting another OTP");
  }
  pendingAadhaarOtps.set(userId, {
    otp,
    requestedAt: Date.now(),
    expiresAt: Date.now() + 5 * 60 * 1000,
    attempts: 0,
  });

  await prisma.$transaction([
    prisma.aadhaarVerification.upsert({
      where: { userId },
      create: {
        userId,
        aadhaarLast4: digits.slice(-4),
        verificationStatus: "otp_sent",
        otpRequestedAt: requestedAt,
      },
      update: {
        aadhaarLast4: digits.slice(-4),
        verificationStatus: "otp_sent",
        otpRequestedAt: requestedAt,
        verifiedAt: null,
      },
    }),
    prisma.profile.update({
      where: { userId },
      data: { aadhaarVerificationStatus: "pending" },
    }),
  ]);

  return {
    aadhaarLast4: digits.slice(-4),
    expiresInSeconds: 300,
    ...(process.env.NODE_ENV !== "production" && { developmentOtp: otp }),
  };
};

export const verifyAadhaarOtp = async (userId, otp) => {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.AADHAAR_PROVIDER !== "mock"
  ) {
    throw new Error(
      "Aadhaar verification is unavailable until an authorized production provider is configured",
    );
  }
  const pending = pendingAadhaarOtps.get(userId);
  if (!pending || pending.expiresAt <= Date.now()) {
    pendingAadhaarOtps.delete(userId);
    throw new Error("Request a new Aadhaar OTP and try again");
  }
  if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
    throw new Error("Enter the 6-digit OTP");
  }
  pending.attempts += 1;
  if (pending.attempts > 5) {
    pendingAadhaarOtps.delete(userId);
    throw new Error("Too many attempts. Request a new OTP");
  }
  if (otp !== pending.otp) {
    throw new Error("The OTP is incorrect");
  }

  const verifiedAt = new Date();
  const verification = await prisma.$transaction(async (transaction) => {
    const result = await transaction.aadhaarVerification.update({
      where: { userId },
      data: { verificationStatus: "verified", verifiedAt },
      select: {
        aadhaarLast4: true,
        verificationStatus: true,
        verifiedAt: true,
      },
    });
    await transaction.profile.update({
      where: { userId },
      data: { aadhaarVerificationStatus: "verified" },
    });
    return result;
  });

  pendingAadhaarOtps.delete(userId);
  return verification;
};
