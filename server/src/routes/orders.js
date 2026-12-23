import express from "express";
import { sessionAuthMiddleware } from "../middleware/auth.js";
import { isDatabaseUnavailableError } from "../utils/errors.js";
import {
  createPayuCheckoutForUser,
  getAvailableCoupons,
  getOrderCatalog,
  getOrderPaymentConfiguration,
  getUserOrders,
  processPayuCallback,
  verifyPayuAttemptForUser,
  validateReferralCodeForUser,
} from "../services/orderService.js";
import { getPayuReturnOrigin } from "../services/payuService.js";

const router = express.Router();

const redirectPayuCallback = async (res, callbackFields) => {
  let result;
  try {
    result = await processPayuCallback(callbackFields);
  } catch (error) {
    console.error("Could not verify PayU payment callback:", error);
    result = {
      status: "pending",
      ...(typeof callbackFields?.udf1 === "string" && {
        attemptId: callbackFields.udf1,
      }),
    };
  }

  const fallbackFrontendUrl =
    process.env.NODE_ENV === "production"
      ? "https://arainas.com"
      : "http://localhost:5173";
  let frontendUrl;
  try {
    frontendUrl = new URL(
      "/portal/orders",
      getPayuReturnOrigin(result?.returnOrigin),
    );
  } catch (error) {
    console.error("Invalid payment return origin; using the default site origin.", error);
    frontendUrl = new URL("/portal/orders", fallbackFrontendUrl);
  }

  const status = ["success", "failed", "pending", "verification_failed"].includes(
    result?.status,
  )
    ? result.status
    : "pending";
  frontendUrl.searchParams.set("payment", status);
  if (status === "success") {
    frontendUrl.searchParams.set("tab", "order-history");
  }
  if (result.orderNumber) {
    frontendUrl.searchParams.set("order", result.orderNumber);
  }
  if (status === "pending" && typeof result.attemptId === "string") {
    frontendUrl.searchParams.set("attempt", result.attemptId);
  }
  res.redirect(303, frontendUrl.toString());
};

router.get("/payu/callback", async (req, res) => {
  await redirectPayuCallback(res, req.query);
});

router.post("/payu/callback", async (req, res) => {
  await redirectPayuCallback(res, req.body);
});

router.get("/catalog", async (req, res) => {
  try {
    res.json({ success: true, data: await getOrderCatalog() });
  } catch (error) {
    console.error("Failed to load order catalog:", error);
    res.status(500).json({
      error: { status: 500, message: "Unable to load available products." },
    });
  }
});

router.use(sessionAuthMiddleware);

router.post("/payment-attempt/:attemptId/verify", async (req, res) => {
  try {
    const result = await verifyPayuAttemptForUser(
      req.userId,
      req.params.attemptId,
    );
    if (result.status === "not_found") {
      return res.status(404).json({
        error: { status: 404, message: "Payment attempt was not found." },
      });
    }
    return res.json({ success: true, data: result });
  } catch (error) {
    const status = isDatabaseUnavailableError(error) ? 503 : 500;
    console.error("Could not retry PayU payment verification:", {
      code: error?.code,
      message: error?.message,
    });
    return res.status(status).json({
      error: {
        status,
        ...(status === 503 && { code: "DATABASE_UNAVAILABLE" }),
        message:
          status === 503
            ? "The payment service is temporarily unreachable. Please check your order history again shortly."
            : "We couldn’t confirm your payment yet. Please check your order history again shortly.",
      },
    });
  }
});

router.get("/payment-config", (req, res) => {
  try {
    res.json({
      success: true,
      data: getOrderPaymentConfiguration(),
    });
  } catch (error) {
    console.error("Failed to load payment configuration:", error);
    const status =
      Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599
        ? error.status
        : 503;
    res.status(status).json({
      error: {
        status,
        message:
          status >= 500
            ? "Online payment is temporarily unavailable. Please try again later."
            : error?.message || "We couldn’t load payment options. Please try again.",
      },
    });
  }
});

router.post("/validate-referral", async (req, res) => {
  try {
    const result = await validateReferralCodeForUser(
      req.userId,
      req.body?.referralCode,
    );
    res.json({ success: true, data: result });
  } catch (error) {
    console.error("Failed to validate referral code:", error);
    res.status(500).json({
      error: { status: 500, message: "Unable to validate referral code." },
    });
  }
});

router.get("/coupons", async (req, res) => {
  try {
    res.json({ success: true, data: await getAvailableCoupons(req.userId) });
  } catch (error) {
    console.error("Failed to load available coupons:", error);
    res.status(500).json({
      error: { status: 500, message: "Unable to load your available coupons." },
    });
  }
});

router.get("/", async (req, res) => {
  try {
    res.json({ success: true, data: await getUserOrders(req.userId) });
  } catch (error) {
    console.error("Failed to load user orders:", error);
    res.status(500).json({
      error: { status: 500, message: "Unable to load your order history." },
    });
  }
});

router.post("/", async (req, res) => {
  try {
    const checkout = await createPayuCheckoutForUser(
      req.userId,
      req.body,
      req.get("origin"),
    );
    res.status(201).json({
      success: true,
      data: checkout,
    });
  } catch (error) {
    const databaseUnavailable = isDatabaseUnavailableError(error);
    const candidateStatus =
      (databaseUnavailable ? 503 : error?.status) ||
      (typeof error?.message === "string" && error.message.includes("unavailable")
        ? 409
        : error?.code
          ? 500
          : 400);
    const status =
      Number.isInteger(candidateStatus) && candidateStatus >= 400 && candidateStatus <= 599
        ? candidateStatus
        : 500;
    res.status(status).json({
      error: {
        status,
        ...(databaseUnavailable && { code: "DATABASE_UNAVAILABLE" }),
        message:
          databaseUnavailable
            ? "The payment service is temporarily unreachable. If you have been charged, contact Araina support before retrying."
            : status >= 500
            ? "We couldn’t start PayU checkout right now. Please try again shortly."
            : error?.message || "We couldn’t place your order. Please try again.",
      },
    });
    if (status >= 500) {
      console.error("Could not start PayU checkout:", {
        code: error?.code,
        message: error?.message,
      });
    }
  }
});

export default router;
