/**
 * ARAINA PRODUCT CONFIGURATION
 *
 * ========================================
 * HOW TO CHANGE PRODUCT INFORMATION:
 * ========================================
 *
 * 1. PRODUCT NAME & DETAILS:
 *    Edit productName and description below
 *
 * 2. ORDER PACKS:
 *    Edit the quantities array for pack names, box counts, and product images.
 *    The backend catalog remains the source of prices.
 *
 * Package labels and images match the order catalog's small-box options.
 * ========================================
 */

export const PRODUCT_CONFIG = {
  productId: "araina-pads-001",
  productName: "Araina Sanitary Pads",
  description: "Premium sanitary pads designed with women's health in focus",
  image: "/assets/product/araina-pads.jpg",

  // The backend catalog remains the source of pricing.
  quantities: [
    {
      boxes: 1,
      packName: "Smart Pack",
      quantityLabel: "1 Small Box",
      image: "/assets/product/smart-pack.png?v=5fc0ceee",
    },
    {
      boxes: 3,
      packName: "Saver Pack",
      quantityLabel: "3 Small Boxes",
      image: "/assets/product/saver-pack.png?v=10a1e995",
    },
    {
      boxes: 6,
      packName: "Power Pack",
      quantityLabel: "6 Small Boxes",
      image: "/assets/product/power-pack.png?v=eb9a1ce2",
    },
    {
      boxes: 20,
      packName: "Mega Box",
      quantityLabel: "20 Small Boxes",
      image: "/assets/product/mega-box.png?v=3ecaa89f",
    },
  ],
};

/**
 * STORAGE CONFIGURATION
 * For uploading live photos and other user assets
 *
 * Currently: STORAGE_PROVIDER=none (no uploads)
 * Future: S3, Supabase, Cloudinary, etc.
 */
export const STORAGE_CONFIG = {
  provider: process.env.VITE_STORAGE_PROVIDER || "none", // none, s3, supabase, cloudinary
  bucket: process.env.VITE_STORAGE_BUCKET || "",
  region: process.env.VITE_STORAGE_REGION || "",
  publicUrl: process.env.VITE_STORAGE_PUBLIC_URL || "",
};

/**
 * PAYMENT CONFIGURATION
 * For processing user payments
 *
 * Currently: PAYMENT_PROVIDER=none (payments disabled)
 * Future: Razorpay, Cashfree, PhonePe, etc.
 */
export const PAYMENT_CONFIG = {
  provider: process.env.VITE_PAYMENT_PROVIDER || "none", // none, razorpay, cashfree, phonepe
  enabled:
    process.env.VITE_PAYMENT_PROVIDER !== "none" &&
    process.env.VITE_PAYMENT_PROVIDER !== undefined,
  // Current order status when payment is not configured
  defaultOrderStatus: "PENDING",
  defaultPaymentStatus: "NOT_CONFIGURED",
};

/**
 * AADHAAR VERIFICATION CONFIGURATION
 * For Aadhaar OTP verification
 *
 * Currently: AADHAAR_PROVIDER=mock (development mode)
 * Future: UIDAI authorized production provider
 */
export const AADHAAR_CONFIG = {
  provider: process.env.VITE_AADHAAR_PROVIDER || "mock", // mock, production
  isMockMode: process.env.VITE_AADHAAR_PROVIDER !== "production",
  mockOTP: "123456", // Development only - for testing
};
