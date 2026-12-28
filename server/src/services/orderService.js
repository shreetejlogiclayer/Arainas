import { randomBytes, randomUUID } from "node:crypto";
import { prisma } from "./authService.js";
import { cleanPhone, isValidIndianPhone } from "../utils/validators.js";
import {
  amountToPaise,
  createPayuCheckout,
  getPayuReturnOrigin,
  isPayuEnabled,
  verifyPayuCallback,
  verifyPayuTransaction,
} from "./payuService.js";
import { deletePaymentProof, savePaymentProof } from "./paymentProofService.js";
import {
  sendOrderConfirmationEmail,
  sendQrOrderEmail,
} from "./orderEmailService.js";

const addressFields = [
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
const failedPayuStatuses = new Set([
  "failure",
  "failed",
  "usercancelled",
  "user_cancelled",
  "cancel",
  "cancelled",
  "canceled",
  "dropped",
  "bounced",
]);
const getCourierDeliveryCharges = (deliveryMethod, boxes) =>
  deliveryMethod === "courier" && boxes === 20 ? 150 : 0;
const reciprocalReferralMessage =
  "This person has already used your referral code, so you can’t use theirs.";
const lockedReferralCodeMessage =
  "A referral code cannot be changed after it has been used for an order.";

const hasReciprocalReferral = (userId, referrerUserId) =>
  prisma.referral.findUnique({
    where: {
      referrerUserId_referredUserId: {
        referrerUserId: userId,
        referredUserId: referrerUserId,
      },
    },
    select: { id: true },
  });

export const validateReferralCodeForUser = async (userId, referralCode) => {
  const normalizedCode =
    typeof referralCode === "string" ? referralCode.trim().toUpperCase() : "";
  if (!normalizedCode) return { valid: false, message: "Enter a referral code" };

  const user = await prisma.profile.findUnique({
    where: { userId },
    select: {
      referralCode: true,
      referredByCode: true,
      referralCodeUsedForOrder: true,
    },
  });
  if (!user) throw new Error("User profile was not found");
  if (user.referralCodeUsedForOrder) {
    if (normalizedCode !== user.referredByCode) {
      return { valid: false, message: lockedReferralCodeMessage };
    }
    const referrer = await prisma.profile.findUnique({
      where: { referralCode: normalizedCode },
      select: { fullName: true },
    });
    return {
      valid: true,
      message: "Referral code applied",
      referrerName: referrer?.fullName || null,
    };
  }
  if (normalizedCode === user.referralCode) {
    return { valid: false, message: "You cannot use your own referral code" };
  }

  const referrer = await prisma.profile.findFirst({
    where: {
      referralCode: normalizedCode,
      user: { status: "active" },
    },
  });
  if (!referrer) {
    return { valid: false, message: "Referral code was not found" };
  }
  if (await hasReciprocalReferral(userId, referrer.userId)) {
    return { valid: false, message: reciprocalReferralMessage };
  }
  return {
    valid: true,
    message: "Referral code applied",
    referrerName: referrer.fullName || null,
  };
};

const lockReferralCodeForOrder = async (transaction, userId, referralCode) => {
  if (!referralCode) return;

  const locked = await transaction.profile.updateMany({
    where: { userId, referralCodeUsedForOrder: false },
    data: {
      referredByCode: referralCode,
      referralCodeUsedForOrder: true,
    },
  });
  if (locked.count === 1) return;

  const profile = await transaction.profile.findUnique({
    where: { userId },
    select: { referredByCode: true, referralCodeUsedForOrder: true },
  });
  if (
    profile?.referralCodeUsedForOrder &&
    profile.referredByCode === referralCode
  ) {
    return;
  }
  throw new Error(lockedReferralCodeMessage);
};

const applyReferralRewards = async (transaction, userId, boxes, referralCodeUsed) => {
  if (!referralCodeUsed) return;

  const profile = await transaction.profile.findUnique({
    where: { userId },
  });
  if (!profile) {
    return;
  }

  const referrerProfile = await transaction.profile.findUnique({
    where: { referralCode: referralCodeUsed },
  });
  if (!referrerProfile || referrerProfile.userId === userId) return;

  await transaction.profile.update({
    where: { userId: referrerProfile.userId },
    data: { referralPoints: { increment: 20 * boxes } },
  });
  await transaction.referral.upsert({
    where: {
      referrerUserId_referredUserId: {
        referrerUserId: referrerProfile.userId,
        referredUserId: userId,
      },
    },
    update: {
      referralCodeUsed: referralCodeUsed,
      status: "completed",
      completedAt: new Date(),
    },
    create: {
      referrerUserId: referrerProfile.userId,
      referredUserId: userId,
      referralCodeUsed,
      status: "completed",
      completedAt: new Date(),
    },
  });
};
const refreshReferralRewards = async (userId) => {
  void userId;
};
const defaultProduct = {
  name: "Araina Sanitary Pads",
  description: "Premium sanitary pads designed with women's health in focus",
  sku: "ARAINA-PADS-001",
  quantities: [
    {
      boxes: 1,
      packName: "Smart Pack",
      quantityLabel: "1 Box",
      pricePerBox: 210,
      mrp: 220,
      discount: 10,
    },
    {
      boxes: 3,
      packName: "Saver Pack",
      quantityLabel: "3 Boxes",
      pricePerBox: 190,
      mrp: 660,
      discount: 90,
    },
    {
      boxes: 6,
      packName: "Power Pack",
      quantityLabel: "6 Boxes",
      pricePerBox: 180,
      mrp: 1320,
      discount: 240,
    },
    {
      boxes: 20,
      packName: "Mega Box",
      quantityLabel: "20 Boxes",
      pricePerBox: 150,
      mrp: 4400,
      discount: 1400,
    },
  ],
};

const normalizeRecipientAddress = (address) => {
  if (!address || typeof address !== "object" || Array.isArray(address)) {
    throw new Error("Enter the delivery address");
  }
  const result = {};
  for (const field of addressFields) {
    if (typeof address[field] !== "string" && address[field] != null) {
      throw new Error(`Enter a valid ${field}`);
    }
    result[field] = address[field]?.trim() || "";
  }
  for (const field of [
    "houseNumber",
    "street",
    "area",
    "city",
    "district",
    "state",
    "pinCode",
  ]) {
    if (!result[field]) throw new Error(`${field} is required`);
  }
  const maxLengths = {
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
  for (const [field, maxLength] of Object.entries(maxLengths)) {
    if (result[field].length > maxLength) {
      throw new Error(`${field} must be ${maxLength} characters or fewer`);
    }
  }
  if (!/^\d{6}$/.test(result.pinCode)) {
    throw new Error("Enter a valid 6-digit PIN code");
  }
  return result;
};

const serializeOrder = (order) => ({
  id: order.id,
  orderNumber: order.orderNumber,
  orderedByName: order.orderedByName,
  orderedByMobile: order.orderedByMobile,
  recipientType: order.recipientType,
  deliveryMethod: order.deliveryMethod,
  deliveryRecipientName: order.deliveryRecipientName,
  subtotal: order.subtotal,
  discount: order.discount,
  referralDiscount: order.referralDiscount || 0,
  pointsRedeemed: order.pointsRedeemed || 0,
  referralCodeUsed: order.referralCodeUsed || null,
  deliveryCharges: order.deliveryCharges || 0,
  total: order.total,
  couponId: order.couponId,
  orderStatus: order.orderStatus,
  paymentStatus: order.paymentStatus,
  payment: order.payment
    ? {
        provider: order.payment.provider,
        transactionId: order.payment.transactionId,
        amount: order.payment.amount,
        status: order.payment.status,
        paidAt:
          order.payment.status === "success" ? order.payment.updatedAt : null,
      }
    : null,
  createdAt: order.createdAt,
  items: order.items.map((item) => ({
    product: item.productNameSnapshot,
    packageName: item.sizeSnapshot,
    boxes: item.quantityBoxes,
    pricePerBox: item.pricePerBoxSnapshot,
    subtotal: item.subtotal,
  })),
  recipient: order.deliveryAddress
    ? {
        name: order.deliveryRecipientName,
        mobile: order.deliveryAddress.recipientMobile,
        alternateMobile: order.deliveryAddress.recipientAlternateMobile,
        address: Object.fromEntries(
          addressFields.map((field) => [field, order.deliveryAddress[field]]),
        ),
        country: order.deliveryAddress.country,
      }
    : null,
});

export const getOrderCatalog = async () => {
  const products = await prisma.product.findMany({
    where: { active: true, name: defaultProduct.name },
    include: {
      pricingTiers: { where: { active: true }, orderBy: { boxes: "asc" } },
    },
    orderBy: { name: "asc" },
  });

  return products.map((product) => ({
    id: product.id,
    name: product.name,
    description: product.description,
    quantities: product.pricingTiers.map((tier) => ({
      boxes: tier.boxes,
      pricePerBox: tier.pricePerBox,
      executiveRate: tier.boxes * tier.pricePerBox,
      ...(() => {
        const pricing = defaultProduct.quantities.find(
          (quantity) => quantity.boxes === tier.boxes,
        );
        return pricing
          ? {
              packName: pricing.packName,
              quantityLabel: pricing.quantityLabel,
              maxPricePerBox: Math.floor(pricing.mrp / tier.boxes),
              mrp: pricing.mrp,
              discount: pricing.mrp - tier.boxes * tier.pricePerBox,
              discountPercentage: ((pricing.mrp - tier.boxes * tier.pricePerBox) / pricing.mrp) * 100,
            }
          : {};
      })(),
    })),
  }));
};

export const getAvailableCoupons = async (userId) => {
  await releaseExpiredPayuCouponReservations();
  return prisma.coupon.findMany({
    where: {
      userId,
      status: "available",
      orderId: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    },
    select: {
      id: true,
      discountType: true,
      discountValue: true,
      expiresAt: true,
    },
    orderBy: { createdAt: "asc" },
  });
};

export const getOrderPaymentConfiguration = () => {
  return {
    enabled: isPayuEnabled(),
    provider: "payu",
  };
};

export const ensureDefaultOrderCatalog = async () => {
  let product = await prisma.product.findUnique({
    where: { name: defaultProduct.name },
  });
  if (!product) {
    product = await prisma.product.create({
      data: {
        name: defaultProduct.name,
        description: defaultProduct.description,
        sku: defaultProduct.sku,
        active: true,
      },
    });
  }

  await prisma.pricingTier.updateMany({
    where: { productId: product.id, active: true },
    data: { active: false },
  });
  await Promise.all(
    defaultProduct.quantities.map(async ({ boxes, pricePerBox, mrp }) => {
      const existingTier = await prisma.pricingTier.findUnique({
        where: { productId_boxes: { productId: product.id, boxes } },
        select: { pricePerBox: true },
      });
      await prisma.pricingTier.upsert({
        where: { productId_boxes: { productId: product.id, boxes } },
        create: { productId: product.id, boxes, pricePerBox, active: true },
        update: {
          active: true,
          ...(existingTier &&
          (existingTier.pricePerBox > Math.floor(mrp / boxes) ||
            (boxes === 1 && existingTier.pricePerBox === 1))
            ? { pricePerBox }
            : {}),
        },
      });
    }),
  );
};

export const getOrderPricing = async () => {
  const product = await prisma.product.findUnique({
    where: { name: defaultProduct.name },
    include: { pricingTiers: { where: { active: true }, orderBy: { boxes: "asc" } } },
  });
  if (!product || product.pricingTiers.length !== defaultProduct.quantities.length) return null;
  if (product.pricingTiers.some((tier) =>
    !defaultProduct.quantities.some((quantity) => quantity.boxes === tier.boxes)
  )) return null;
  return product.pricingTiers.map((tier) => {
    const quantity = defaultProduct.quantities.find((item) => item.boxes === tier.boxes);
    return {
      boxes: tier.boxes,
      pricePerBox: tier.pricePerBox,
      maxPricePerBox: Math.floor(quantity.mrp / tier.boxes),
    };
  });
};

export const updateOrderPricing = async (prices) => {
  const expectedTiers = defaultProduct.quantities;
  if (!Array.isArray(prices) || prices.length !== expectedTiers.length ||
      prices.some((tier, index) => {
        const expected = expectedTiers[index];
        return !tier || tier.boxes !== expected.boxes ||
          !Number.isSafeInteger(tier.pricePerBox) || tier.pricePerBox < 1 ||
          tier.pricePerBox > Math.floor(expected.mrp / expected.boxes);
      })) {
    const error = new Error("Enter a whole-number price within the allowed range for each box option.");
    error.status = 400;
    throw error;
  }

  const product = await prisma.product.findUnique({ where: { name: defaultProduct.name } });
  if (!product) {
    const error = new Error("The product price tiers are not available.");
    error.status = 503;
    throw error;
  }
  const tiers = await prisma.pricingTier.findMany({
    where: { productId: product.id, active: true },
    select: { boxes: true },
  });
  if (tiers.length !== expectedTiers.length ||
      tiers.some(({ boxes }) => !expectedTiers.some((tier) => tier.boxes === boxes))) {
    const error = new Error("The product price tiers are not available.");
    error.status = 503;
    throw error;
  }
  await prisma.$transaction(prices.map(({ boxes, pricePerBox }) =>
    prisma.pricingTier.update({
      where: { productId_boxes: { productId: product.id, boxes } },
      data: { pricePerBox },
    })
  ));
  return getOrderPricing();
};

const prepareOrderDetails = async (userId, input) => {
  const { boxes, recipientType } = input;
  const referralCode =
    typeof input.referralCode === "string"
      ? input.referralCode.trim().toUpperCase()
      : "";
  const redeemPoints =
    Number.isInteger(input.redeemPoints) ? input.redeemPoints : 0;
  const deliveryMethod = input.deliveryMethod ?? "courier";
  const [product, tier, user] = await Promise.all([
    prisma.product.findFirst({
      where: { active: true, name: defaultProduct.name },
    }),
    prisma.pricingTier.findFirst({
      where: {
        boxes,
        active: true,
        product: { active: true, name: defaultProduct.name },
      },
    }),
    prisma.user.findUnique({
      where: { id: userId },
      include: {
        profile: true,
        addresses: {
          orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
          take: 1,
        },
      },
    }),
  ]);
  if (!Number.isInteger(boxes) || boxes <= 0) {
    throw new Error("Select a valid order quantity");
  }
  if (!["self", "other"].includes(recipientType)) {
    throw new Error("Choose whether this order is for you or someone else");
  }
  if (!["hand", "courier"].includes(deliveryMethod)) {
    throw new Error("Choose a valid delivery method");
  }
  if (deliveryMethod === "hand" && recipientType !== "self") {
    throw new Error("By Hand orders must be for yourself");
  }
  if (!product) throw new Error("The selected product is unavailable");
  if (!tier) throw new Error("Selected quantity is unavailable");
  if (!user || user.status !== "active") {
    throw new Error("Your account cannot place an order");
  }
  if (!user.profile?.fullName?.trim() || !user.mobile) {
    throw new Error("Complete your profile before placing an order");
  }

  let recipient;
  let address;
  if (recipientType === "self") {
    const savedAddress = user.addresses[0];
    if (!savedAddress) {
      throw new Error("Add a delivery address to your profile before ordering for yourself");
    }
    recipient = {
      name: user.profile.fullName.trim(),
      mobile: cleanPhone(user.mobile),
      alternateMobile: user.profile.alternateMobile
        ? cleanPhone(user.profile.alternateMobile)
        : null,
    };
    address = normalizeRecipientAddress(savedAddress);
  } else {
    const details = input.recipient;
    if (!details || typeof details !== "object" || Array.isArray(details)) {
      throw new Error("Enter the recipient details");
    }
    if (typeof details.fullName !== "string" || details.fullName.trim().length < 2 ||
        details.fullName.trim().length > 255) {
      throw new Error("Enter the recipient's full name");
    }
    if (typeof details.mobile !== "string" ||
        !isValidIndianPhone(cleanPhone(details.mobile))) {
      throw new Error("Enter a valid 10-digit recipient mobile number");
    }
    if (details.alternateMobile != null && typeof details.alternateMobile !== "string") {
      throw new Error("Enter a valid alternate mobile number");
    }
    const alternateMobile = details.alternateMobile?.trim()
      ? cleanPhone(details.alternateMobile)
      : null;
    if (alternateMobile && !isValidIndianPhone(alternateMobile)) {
      throw new Error("Enter a valid 10-digit alternate mobile number");
    }
    recipient = {
      name: details.fullName.trim(),
      mobile: cleanPhone(details.mobile),
      alternateMobile,
    };
    address = normalizeRecipientAddress(details.address);
  }

  const subtotal = tier.boxes * tier.pricePerBox;
  const packageDetails = defaultProduct.quantities.find(
    (quantity) => quantity.boxes === tier.boxes,
  );
  if (!packageDetails) {
    throw new Error("Selected package is unavailable");
  }
  const deliveryCharges = getCourierDeliveryCharges(deliveryMethod, tier.boxes);
  if (redeemPoints < 0) {
    throw new Error("Enter a valid points amount");
  }
  if (redeemPoints > (user.profile?.referralPoints || 0)) {
    throw new Error("You do not have enough referral points");
  }

  let referralCodeUsed = null;
  let referralDiscount = 0;
  const previouslyUsedReferralCode = user.profile?.referralCodeUsedForOrder
    ? user.profile.referredByCode
    : null;
  if (user.profile?.referralCodeUsedForOrder && !previouslyUsedReferralCode) {
    throw new Error(lockedReferralCodeMessage);
  }
  if (
    previouslyUsedReferralCode &&
    referralCode &&
    referralCode !== previouslyUsedReferralCode
  ) {
    throw new Error(lockedReferralCodeMessage);
  }
  const effectiveReferralCode = previouslyUsedReferralCode || referralCode;
  if (effectiveReferralCode) {
    if (
      !previouslyUsedReferralCode &&
      effectiveReferralCode === user.profile?.referralCode
    ) {
      throw new Error("You cannot use your own referral code");
    }
    const referrer = await prisma.profile.findFirst({
      where: {
        referralCode: effectiveReferralCode,
        ...(!previouslyUsedReferralCode && { user: { status: "active" } }),
      },
    });
    if (!referrer) {
      throw new Error("Referral code was not found");
    }
    if (
      !previouslyUsedReferralCode &&
      (await hasReciprocalReferral(userId, referrer.userId))
    ) {
      throw new Error(reciprocalReferralMessage);
    }
    referralCodeUsed = effectiveReferralCode;
    referralDiscount = tier.boxes * 5;
  }

  const availableAfterReferral =
    subtotal - referralDiscount + deliveryCharges;
  const pointsRedeemed = Math.min(redeemPoints, Math.max(0, availableAfterReferral));
  if (redeemPoints !== pointsRedeemed) {
    throw new Error("Points cannot exceed the order amount");
  }

  return {
    boxes,
    recipientType,
    couponId: null,
    deliveryMethod,
    product,
    tier,
    packageName: packageDetails.packName,
    quantityLabel: packageDetails.quantityLabel,
    user,
    recipient,
    address,
    subtotal,
    deliveryCharges,
    referralCodeUsed,
    referralDiscount,
    pointsRedeemed,
  };
};

export const createOrder = async (userId, input) => {
  const paymentProof = input.paymentProof;
  if (!paymentProof || typeof paymentProof !== "object") {
    const error = new Error("Upload your payment screenshot before placing the order.");
    error.status = 400;
    throw error;
  }
  const {
    recipientType,
    deliveryMethod,
    product,
    tier,
    packageName,
    user,
    recipient,
    address,
    subtotal,
    deliveryCharges,
    referralCodeUsed,
    referralDiscount,
    pointsRedeemed,
  } = await prepareOrderDetails(userId, input);
  const orderId = randomUUID();
  const savedProof = await savePaymentProof(paymentProof);
  let order;
  try {
    order = await prisma.$transaction(async (transaction) => {
      const discount = referralDiscount + pointsRedeemed;
      if (subtotal - discount + deliveryCharges <= 0) {
        throw new Error("The order total must be greater than zero.");
      }
      if (pointsRedeemed > 0) {
        const pointsUpdate = await transaction.profile.updateMany({
          where: {
            userId,
            referralPoints: { gte: pointsRedeemed },
          },
          data: { referralPoints: { decrement: pointsRedeemed } },
        });
        if (pointsUpdate.count !== 1) {
          throw new Error("You do not have enough referral points");
        }
      }
      await lockReferralCodeForOrder(transaction, userId, referralCodeUsed);

      return transaction.order.create({
        data: {
          id: orderId,
          orderNumber: `AR-${Date.now()}-${randomUUID().slice(0, 8).toUpperCase()}`,
          userId,
          orderedByName: user.profile.fullName.trim(),
          orderedByMobile: cleanPhone(user.mobile),
          recipientType,
          deliveryMethod,
          deliveryRecipientName: recipient.name,
          subtotal,
          discount,
          referralDiscount,
          pointsRedeemed,
          referralCodeUsed,
          deliveryCharges,
          total: subtotal - discount + deliveryCharges,
          couponId: null,
          paymentStatus: "pending",
          orderStatus: "pending",
          items: {
            create: {
              productNameSnapshot: product.name,
              sizeSnapshot: packageName,
              quantityBoxes: tier.boxes,
              pricePerBoxSnapshot: tier.pricePerBox,
              subtotal,
            },
          },
          payment: {
            create: {
              provider: "qr_code",
              status: "pending",
              amount: subtotal - discount + deliveryCharges,
              paymentProofKey: savedProof.storageKey,
            },
          },
          deliveryAddress: {
            create: {
              ...address,
              recipientMobile: recipient.mobile,
              recipientAlternateMobile: recipient.alternateMobile,
              country: "India",
            },
          },
        },
        include: { items: true, deliveryAddress: true, payment: true },
      });
    });
  } catch (error) {
    await deletePaymentProof(savedProof.storageKey).catch((cleanupError) => {
      console.error("Failed to clean up an unlinked payment proof:", cleanupError);
    });
    throw error;
  }

  const serializedOrder = serializeOrder(order);
  let emailSent = true;
  try {
    const emailOrder = await prisma.order.findUnique({
      where: { id: order.id },
      include: { items: true, deliveryAddress: true },
    });
    await sendQrOrderEmail(emailOrder, savedProof.storageKey);
  } catch (error) {
    emailSent = false;
    console.error("Could not email QR payment order:", {
      orderNumber: order.orderNumber,
      code: error?.code,
      responseCode: error?.responseCode,
    });
  }
  return { ...serializedOrder, emailSent };
};

const releaseExpiredPayuCouponReservations = async () => {
  const expiredAttempts = await prisma.paymentAttempt.findMany({
    where: {
      status: "pending",
      expiresAt: { lte: new Date() },
    },
    select: {
      id: true,
      userId: true,
      couponId: true,
      checkoutData: true,
    },
  });
  if (!expiredAttempts.length) return;

  await prisma.coupon.updateMany({
    where: {
      orderId: { in: expiredAttempts.map(({ id }) => id) },
      status: "available",
    },
    data: { orderId: null },
  });
  await prisma.$transaction(
    expiredAttempts.map((attempt) => {
      const pointsRedeemed =
        Number(attempt.checkoutData?.pointsRedeemed) || 0;
      return pointsRedeemed > 0
        ? prisma.profile.update({
            where: { userId: attempt.userId },
            data: { referralPoints: { increment: pointsRedeemed } },
          })
        : prisma.paymentAttempt.update({
            where: { id: attempt.id },
            data: { status: "failed" },
          });
    }),
  );
  await prisma.paymentAttempt.updateMany({
    where: { id: { in: expiredAttempts.map(({ id }) => id) } },
    data: { status: "failed", checkoutData: {} },
  });
};

const createPayuOrderFromAttempt = async (attempt, transactionId) => {
  const result = await prisma.$transaction(async (transaction) => {
    const currentAttempt = await transaction.paymentAttempt.findUnique({
      where: { id: attempt.id },
    });
    if (!currentAttempt || currentAttempt.status !== "pending") {
      const existingOrder = await transaction.order.findUnique({
        where: { id: attempt.id },
        include: { items: true, deliveryAddress: true, payment: true },
      });
      if (existingOrder?.paymentStatus === "success") {
        return { order: serializeOrder(existingOrder), created: false };
      }
      throw new Error("The payment attempt is no longer available.");
    }

    const details = currentAttempt.checkoutData;
    if (currentAttempt.couponId) {
      const coupon = await transaction.coupon.updateMany({
        where: {
          id: currentAttempt.couponId,
          userId: currentAttempt.userId,
          status: "available",
          OR: [{ orderId: currentAttempt.id }, { orderId: null }],
        },
        data: { orderId: currentAttempt.id, status: "used", usedAt: new Date() },
      });
      if (coupon.count !== 1) {
        throw new Error("The payment succeeded, but the reserved coupon is no longer available.");
      }
    }
    await lockReferralCodeForOrder(
      transaction,
      currentAttempt.userId,
      details.referralCodeUsed || null,
    );

    const order = await transaction.order.create({
      data: {
        id: currentAttempt.id,
        orderNumber: `AR-${Date.now()}-${randomUUID().slice(0, 8).toUpperCase()}`,
        userId: currentAttempt.userId,
        orderedByName: details.orderedByName,
        orderedByMobile: details.orderedByMobile,
        recipientType: details.recipientType,
        deliveryMethod: details.deliveryMethod,
        deliveryRecipientName: details.deliveryRecipientName,
        subtotal: details.subtotal,
        discount: details.discount,
        referralDiscount: details.referralDiscount || 0,
        pointsRedeemed: details.pointsRedeemed || 0,
        referralCodeUsed: details.referralCodeUsed || null,
        deliveryCharges: details.deliveryCharges || 0,
        total: details.total,
        couponId: details.couponId,
        paymentStatus: "success",
        orderStatus: "pending",
        items: { create: details.item },
        payment: {
          create: {
            provider: "payu",
            status: "success",
            transactionId,
            amount: currentAttempt.amount,
          },
        },
        deliveryAddress: { create: details.address },
      },
      include: { items: true, deliveryAddress: true, payment: true },
    });
    await applyReferralRewards(
      transaction,
      currentAttempt.userId,
      details.item.quantityBoxes,
      details.referralCodeUsed,
    );
    await transaction.paymentAttempt.delete({
      where: { id: currentAttempt.id },
    });
    return { order: serializeOrder(order), created: true };
  });
  if (result.created) {
    await refreshReferralRewards(attempt.userId);
  }
  return result;
};

const markPayuAttemptFailed = async (attemptId) =>
  prisma.$transaction(async (transaction) => {
    const attempt = await transaction.paymentAttempt.findUnique({
      where: { id: attemptId },
    });
    if (!attempt || attempt.status !== "pending") return;
    const pointsRedeemed =
      Number(attempt.checkoutData?.pointsRedeemed) || 0;
    await transaction.paymentAttempt.update({
      where: { id: attemptId },
      data: { status: "failed", couponId: null, checkoutData: {} },
    });
    if (attempt.couponId) {
      await transaction.coupon.updateMany({
        where: {
          id: attempt.couponId,
          userId: attempt.userId,
          orderId: attemptId,
          status: "available",
        },
        data: { orderId: null },
      });
    }
    if (pointsRedeemed > 0) {
      await transaction.profile.update({
        where: { userId: attempt.userId },
        data: { referralPoints: { increment: pointsRedeemed } },
      });
    }
  });

const processPayuAttempt = async (attempt, returnOrigin = "") => {
  const withAttemptStatus = (status, details = {}) => ({
    status,
    returnOrigin,
    ...(status === "pending" && { attemptId: attempt.id }),
    ...details,
  });

  if (attempt.status === "success") {
    const order = await prisma.order.findUnique({
      where: { id: attempt.id },
      select: { orderNumber: true },
    });
    return withAttemptStatus("success", { orderNumber: order?.orderNumber });
  }
  if (attempt.status === "failed") return withAttemptStatus("failed");

  const verification = await verifyPayuTransaction(attempt.transactionId);
  if (!verification.verified) return withAttemptStatus("pending");
  if (
    verification.status === "success" &&
    amountToPaise(String(verification.amount)) === attempt.amount * 100
  ) {
    const { order, created } = await createPayuOrderFromAttempt(
      attempt,
      attempt.transactionId,
    );
    if (created) {
      try {
        await sendOrderConfirmationEmail(order);
      } catch (error) {
        console.error("Could not email paid PayU order:", {
          orderNumber: order.orderNumber,
          code: error?.code,
          responseCode: error?.responseCode,
        });
      }
    }
    return withAttemptStatus("success", { orderNumber: order.orderNumber });
  }
  if (failedPayuStatuses.has(verification.status)) {
    await markPayuAttemptFailed(attempt.id);
    return withAttemptStatus("failed");
  }
  return withAttemptStatus("pending");
};

export const verifyPayuAttemptForUser = async (userId, attemptId) => {
  const attempt = await prisma.paymentAttempt.findFirst({
    where: { id: attemptId, userId },
  });
  if (!attempt) {
    const order = await prisma.order.findFirst({
      where: { id: attemptId, userId, paymentStatus: "success" },
      select: { orderNumber: true, payment: { select: { provider: true } } },
    });
    if (order?.payment?.provider === "payu") {
      return { status: "success", orderNumber: order.orderNumber };
    }
    return { status: "not_found" };
  }

  const result = await processPayuAttempt(attempt);
  return {
    status: result.status,
    ...(result.orderNumber && { orderNumber: result.orderNumber }),
  };
};

export const createPayuCheckoutForUser = async (userId, input, requestOrigin) => {
  if (!isPayuEnabled()) {
    const error = new Error("PayU checkout is not enabled.");
    error.status = 503;
    throw error;
  }
  const returnOrigin = getPayuReturnOrigin(requestOrigin);
  await releaseExpiredPayuCouponReservations();
  const {
    recipientType,
    deliveryMethod,
    product,
    tier,
    packageName,
    user,
    recipient,
    address,
    subtotal,
    deliveryCharges,
    referralCodeUsed,
    referralDiscount,
    pointsRedeemed,
  } = await prepareOrderDetails(userId, input);

  const discount = referralDiscount + pointsRedeemed;
  const totalBeforePayment = subtotal - discount + deliveryCharges;
  if (totalBeforePayment <= 0) {
    throw new Error("PayU checkout requires an order total greater than zero.");
  }

  const attemptId = randomUUID();
  const transactionId = `AR${randomBytes(11).toString("hex")}`;
  const total = subtotal - discount + deliveryCharges;
  const checkoutData = {
    orderedByName: user.profile.fullName.trim(),
    orderedByMobile: cleanPhone(user.mobile),
    returnOrigin,
    recipientType,
    deliveryMethod,
    deliveryRecipientName: recipient.name,
    subtotal,
    discount,
    referralDiscount,
    pointsRedeemed,
    referralCodeUsed,
    deliveryCharges,
    total,
    couponId: null,
    item: {
      productNameSnapshot: product.name,
      sizeSnapshot: packageName,
      quantityBoxes: tier.boxes,
      pricePerBoxSnapshot: tier.pricePerBox,
      subtotal,
    },
    address: {
      ...address,
      recipientMobile: recipient.mobile,
      recipientAlternateMobile: recipient.alternateMobile,
      country: "India",
    },
  };
  const payuCheckout = createPayuCheckout(
    {
      id: attemptId,
      total,
      orderedByName: checkoutData.orderedByName,
      orderedByMobile: checkoutData.orderedByMobile,
      returnOrigin,
      items: [{ product: product.name }],
    },
    transactionId,
  );

  const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
  await prisma.$transaction(async (transaction) => {
    if (pointsRedeemed > 0) {
      const pointsUpdate = await transaction.profile.updateMany({
        where: {
          userId,
          referralPoints: { gte: pointsRedeemed },
        },
        data: { referralPoints: { decrement: pointsRedeemed } },
      });
      if (pointsUpdate.count !== 1) {
        throw new Error("You do not have enough referral points");
      }
    }
    await transaction.paymentAttempt.create({
      data: {
        id: attemptId,
        userId,
        transactionId,
        amount: total,
        couponId: null,
        checkoutData,
        expiresAt,
      },
    });
  });
  return payuCheckout;
};

export const processPayuCallback = async (callbackFields) => {
  const callback = verifyPayuCallback(callbackFields);
  if (!callback) return { status: "verification_failed" };
  const withReturnOrigin = (status, details = {}) => ({
    status,
    returnOrigin: callback.returnOrigin,
    ...details,
  });

  const attempt = await prisma.paymentAttempt.findUnique({
    where: { id: callback.orderId },
  });
  if (attempt) {
    if (
      attempt.transactionId !== callback.transactionId ||
      amountToPaise(callback.amount) !== attempt.amount * 100
    ) {
      return withReturnOrigin("verification_failed");
    }
    return processPayuAttempt(attempt, callback.returnOrigin);
  }

  // Process callbacks for orders created by the earlier PayU integration.
  const order = await prisma.order.findUnique({
    where: { id: callback.orderId },
    include: { payment: true },
  });
  if (
    !order ||
    !order.payment ||
    order.payment.provider !== "payu" ||
    order.payment.transactionId !== callback.transactionId ||
    amountToPaise(callback.amount) !== order.payment.amount * 100
  ) {
    return withReturnOrigin("verification_failed");
  }

  if (order.paymentStatus === "success") {
    return withReturnOrigin("success", { orderNumber: order.orderNumber });
  }

  const verification = await verifyPayuTransaction(callback.transactionId);
  if (!verification.verified) return withReturnOrigin("pending");

  if (
    verification.status === "success" &&
    amountToPaise(String(verification.amount)) === order.payment.amount * 100
  ) {
    await updateOrderPaymentStatus(order.id, "success", {
      status: "success",
      transactionId: callback.transactionId,
    });
    return withReturnOrigin("success", { orderNumber: order.orderNumber });
  }

  if (failedPayuStatuses.has(verification.status)) {
    await updateOrderPaymentStatus(order.id, "failed", {
      status: "failed",
      transactionId: callback.transactionId,
    });
    await prisma.order.delete({ where: { id: order.id } });
    return withReturnOrigin("failed", { orderNumber: order.orderNumber });
  }

  return withReturnOrigin("pending", { orderNumber: order.orderNumber });
};

export const updateOrderPaymentStatus = async (
  orderId,
  paymentStatus,
  paymentUpdate = null,
) => {
  if (!["pending", "success", "failed"].includes(paymentStatus)) {
    throw new Error("Select a valid payment status");
  }

  let paidUserId;
  let wasAlreadySuccessful = false;
  const order = await prisma.$transaction(async (transaction) => {
    const existingOrder = await transaction.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        userId: true,
        couponId: true,
        pointsRedeemed: true,
        referralCodeUsed: true,
        items: { select: { quantityBoxes: true } },
        paymentStatus: true,
        payment: { select: { id: true } },
      },
    });
    if (!existingOrder) throw new Error("Order not found");
    paidUserId = existingOrder.userId;
    if (existingOrder.paymentStatus === "success") {
      wasAlreadySuccessful = true;
      if (paymentStatus !== "success") {
        throw new Error("A successful payment cannot be changed");
      }
      if (existingOrder.payment && paymentStatus === "success") {
        await transaction.payment.update({
          where: { orderId },
          data: { status: paymentStatus, ...paymentUpdate },
        });
      }
      const completedOrder = await transaction.order.findUnique({
        where: { id: orderId },
        include: { items: true, deliveryAddress: true, payment: true },
      });
      return serializeOrder(completedOrder);
    }

    const changed = await transaction.order.updateMany({
      where: { id: orderId, paymentStatus: existingOrder.paymentStatus },
      data: {
        paymentStatus,
        ...(paymentStatus === "failed" ? { orderStatus: "cancelled" } : {}),
      },
    });
    if (changed.count !== 1) {
      throw new Error("Payment status changed; reload the order and retry");
    }
    if (
      paymentStatus === "success" &&
      existingOrder.paymentStatus !== "success"
    ) {
      await applyReferralRewards(
        transaction,
        existingOrder.userId,
        existingOrder.items[0]?.quantityBoxes || 0,
        existingOrder.referralCodeUsed,
      );
    } else if (
      paymentStatus === "failed" &&
      existingOrder.paymentStatus !== "failed" &&
      existingOrder.pointsRedeemed > 0
    ) {
      await transaction.profile.update({
        where: { userId: existingOrder.userId },
        data: {
          referralPoints: { increment: existingOrder.pointsRedeemed },
        },
      });
    }
    if (
      existingOrder.couponId &&
      paymentStatus === "pending" &&
      existingOrder.paymentStatus === "failed"
    ) {
      const reserved = await transaction.coupon.updateMany({
        where: {
          id: existingOrder.couponId,
          userId: existingOrder.userId,
          orderId: null,
          status: "available",
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
        data: { orderId },
      });
      if (reserved.count !== 1) {
        throw new Error("The order coupon is no longer available");
      }
    } else if (
      existingOrder.couponId &&
      paymentStatus === "success" &&
      existingOrder.paymentStatus !== "success"
    ) {
      let redeemed = await transaction.coupon.updateMany({
        where: {
          id: existingOrder.couponId,
          userId: existingOrder.userId,
          orderId,
          status: "available",
        },
        data: { status: "used", usedAt: new Date() },
      });
      if (redeemed.count !== 1) {
        const reclaimed = await transaction.coupon.updateMany({
          where: {
            id: existingOrder.couponId,
            userId: existingOrder.userId,
            orderId: null,
            status: "available",
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
          },
          data: { orderId },
        });
        if (reclaimed.count === 1) {
          redeemed = await transaction.coupon.updateMany({
            where: {
              id: existingOrder.couponId,
              userId: existingOrder.userId,
              orderId,
              status: "available",
            },
            data: { status: "used", usedAt: new Date() },
          });
        }
      }
      if (redeemed.count !== 1) {
        throw new Error("The order coupon could not be redeemed");
      }
    } else if (
      existingOrder.couponId &&
      paymentStatus === "failed" &&
      existingOrder.paymentStatus !== "success"
    ) {
      await transaction.coupon.updateMany({
        where: {
          id: existingOrder.couponId,
          userId: existingOrder.userId,
          orderId,
          status: "available",
        },
        data: { orderId: null },
      });
    }

    if (existingOrder.payment) {
      await transaction.payment.update({
        where: { orderId },
        data: { status: paymentStatus, ...paymentUpdate },
      });
    }

    const order = await transaction.order.findUnique({
      where: { id: orderId },
      include: { items: true, deliveryAddress: true, payment: true },
    });
    return serializeOrder(order);
  });
  if (paymentStatus === "success") {
    await refreshReferralRewards(paidUserId);
    if (!wasAlreadySuccessful) {
      try {
        await sendOrderConfirmationEmail(order);
      } catch (error) {
        console.error("Could not email confirmed order:", {
          orderNumber: order.orderNumber,
          code: error?.code,
          responseCode: error?.responseCode,
        });
      }
    }
  }
  return order;
};

export const getUserOrders = async (userId) => {
  const orders = await prisma.order.findMany({
    where: { userId, paymentStatus: { not: "failed" } },
    include: { items: true, deliveryAddress: true, payment: true },
    orderBy: { createdAt: "desc" },
  });
  return orders.map(serializeOrder);
};
