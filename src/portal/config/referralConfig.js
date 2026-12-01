/**
 * ARAINA REFERRAL & COUPON CONFIGURATION
 *
 * ========================================
 * HOW TO CHANGE REFERRAL SETTINGS:
 * ========================================
 *
 * 1. QUALIFYING REFERRALS REQUIRED FOR COUPON:
 *    Edit REFERRALS_REQUIRED_FOR_COUPON
 *    Default: 2 (each referred user must complete a qualifying order)
 *
 * 2. COUPON DISCOUNT TYPE:
 *    Change between "flat" (₹400 off) or "percentage" (10% off)
 *
 * 3. COUPON DISCOUNT VALUE:
 *    Edit DISCOUNT_VALUE
 *    If type is "flat": value in rupees (e.g., 100)
 *    If type is "percentage": value in percent (e.g., 10)
 *
 * 4. COUPON EXPIRY (optional):
 *    Edit COUPON_EXPIRY_DAYS (0 = never expires)
 *
 * ========================================
 */

export const REFERRAL_CONFIG = {
  // After how many referred users complete a qualifying order?
  referralsRequiredForCoupon: 2,

  // Description for UI display
  referralDescription:
    "Refer two friends who each complete a ₹3,000+ order, after you complete a ₹3,000+ order, to earn ₹400 off.",

  // Coupon earned after reaching the referral threshold
  couponRewardDescription:
    "₹400 referral reward after every two qualifying referrals",
};

export const COUPON_CONFIG = {
  // Discount type: "flat" or "percentage"
  // "flat": Fixed amount off (e.g., ₹400 off)
  // "percentage": Percentage discount (e.g., 10% off)
  discountType: "flat", // or "percentage"

  // Discount value
  // If discountType is "flat": value in rupees (e.g., 400)
  // If discountType is "percentage": value in percent (e.g., 10)
  discountValue: 400,

  // Coupon expiry in days (0 = never expires)
  expiryDays: 0,

  // Minimum order amount to apply coupon (0 = no minimum)
  minimumOrderAmount: 0,

  // Maximum uses per coupon (0 = unlimited)
  maxUses: 1,
};

/**
 * Helper function to format coupon description for display
 */
export const formatCouponDescription = () => {
  const { discountType, discountValue } = COUPON_CONFIG;

  if (discountType === "percentage") {
    return `${discountValue}% OFF`;
  }
  return `₹${discountValue} OFF`;
};

/**
 * Helper function to calculate coupon discount amount
 */
export const calculateCouponDiscount = (subtotal) => {
  const { discountType, discountValue } = COUPON_CONFIG;

  if (discountType === "percentage") {
    return Math.round((subtotal * discountValue) / 100);
  }
  return discountValue;
};

/**
 * Helper function to format discount for display
 */
export const formatDiscountDisplay = (amount) => {
  return `₹${amount.toLocaleString("en-IN")}`;
};
