import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Download,
  LoaderCircle,
  MapPin,
  PackageCheck,
  ShoppingBag,
  UserRound,
} from "lucide-react";
import PortalLayout from "../../components/PortalLayout/PortalLayout";
import {
  formatCurrency,
  formatDateTime,
  formatPhone,
  isValidIndianPhone,
  isValidPIN,
} from "../../utils/formatters";
import { getPortalErrorMessage } from "../../utils/errorMessages";
import { requestPortalJson } from "../../utils/portalApi";
import { COMPANY_INFO } from "../../../config/siteConfig";
import { PRODUCT_CONFIG } from "../../config/productConfig";

const blankRecipient = {
  fullName: "",
  mobile: "",
  alternateMobile: "",
  address: {
    houseNumber: "",
    building: "",
    street: "",
    area: "",
    landmark: "",
    village: "",
    city: "",
    district: "",
    state: "",
    pinCode: "",
  },
};

const paymentHistoryLengthKey = "araina-payment-history-length";
const paymentReturnUrlKey = "araina-payment-return-url";
const normalizedPaymentReturnUrlKey = "araina-normalized-payment-return-url";

const inputClass =
  "w-full min-w-0 rounded-xl border border-araina-pink/20 bg-white px-4 py-3 text-sm outline-none transition placeholder:text-araina-black/35 focus:border-araina-pink focus:ring-4 focus:ring-araina-pink/10";

const escapeHtml = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character],
  );

const getAddressLines = (address = {}) =>
  [
    [address.houseNumber, address.building, address.street]
      .filter(Boolean)
      .join(", "),
    [address.area, address.landmark, address.village]
      .filter(Boolean)
      .join(", "),
    [address.city, address.district, address.state, address.pinCode]
      .filter(Boolean)
      .join(", "),
    address.country || "India",
  ].filter(Boolean);

const getPaymentStatusLabel = (status) => {
  if (status === "success") return "Payment successful";
  if (status === "pending") return "Payment pending verification";
  if (status === "failed") return "Payment failed";
  return "Payment not configured";
};

const getPaymentMethodLabel = (provider) =>
  provider === "qr_code"
    ? "By QR code"
    : provider === "payu"
      ? "PayU"
      : provider || "Not available";

const getDeliveryMethodLabel = (method) =>
  method === "hand" ? "By Hand" : "Courier";

const getCourierDeliveryCharges = (deliveryMethod, boxes) =>
  deliveryMethod === "courier" && boxes === 20
    ? 150
    : 0;

const getPackageLabel = (item) => {
  if (item.packageName) {
    const pack = PRODUCT_CONFIG.quantities.find(
      (option) => option.boxes === item.boxes,
    );
    return `${item.packageName} · ${pack?.quantityLabel || `${item.boxes} ${item.boxes === 1 ? "Box" : "Boxes"}`}`;
  }
  const pack = PRODUCT_CONFIG.quantities.find(
    (option) => option.boxes === item.boxes,
  );
  return `${pack?.packName || "Araina Pack"} · ${pack?.quantityLabel || `${item.boxes} ${item.boxes === 1 ? "Box" : "Boxes"}`}`;
};

const getInvoiceHtml = (order) => {
  const item = order.items?.[0] || {};
  const recipient = order.recipient || {};
  const deliveryCharges =
    order.deliveryCharges ??
    getCourierDeliveryCharges(order.deliveryMethod, item.boxes);
  const address = recipient.address || {};
  const addressHtml = getAddressLines({
    ...address,
    country: recipient.country,
  })
    .map((line) => `<div>${escapeHtml(line)}</div>`)
    .join("");
  const paymentStatus = getPaymentStatusLabel(order.paymentStatus);
  const paymentDetails =
    order.payment?.status === "success"
      ? `<div class="status"><strong>Payment method:</strong> ${escapeHtml(getPaymentMethodLabel(order.payment.provider))} · <strong>Payment reference:</strong> ${escapeHtml(order.payment.transactionId || "Not available")} · <strong>Paid:</strong> ${escapeHtml(formatDateTime(order.payment.paidAt))}</div>`
      : "";
  const paymentFooter =
    order.paymentStatus === "success"
      ? "This receipt confirms your order and verified payment."
      : order.paymentStatus === "not_configured"
        ? "This receipt confirms your order; online payment collection is not enabled."
        : "This receipt confirms your order; payment confirmation is pending.";

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Araina Order ${escapeHtml(order.orderNumber)}</title>
<style>
*{box-sizing:border-box}body{margin:0;padding:32px;background:#f7f7f7;color:#202020;font:14px Arial,sans-serif;line-height:1.55}
.sheet{max-width:850px;margin:auto;background:#fff;padding:32px 40px;border:1px solid #f1dce1;border-radius:18px;box-shadow:0 12px 36px #ef5f7d14}
.brand-logo{display:block;width:180px;height:auto;max-height:72px;object-fit:contain;object-position:left center;margin:0 0 16px}
.top{display:flex;justify-content:space-between;gap:24px;align-items:flex-start;padding-bottom:24px;border-bottom:2px solid #ef5f7d}.muted{color:#6b7280;font-size:12px}.right{text-align:right}.title{font-size:24px;font-weight:800;letter-spacing:.08em}.number{color:#ef5f7d;font-weight:bold}
.people{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:14px 0}.card{padding:10px 12px;border:1px solid #f2e1e5;border-radius:12px}.label{margin:0 0 5px;color:#ef5f7d;font-weight:bold;font-size:10px;letter-spacing:.13em;text-transform:uppercase}.person{font-weight:bold}.info{color:#555;font-size:12px;margin-top:2px;overflow-wrap:anywhere}
table{width:100%;border-collapse:collapse;margin:8px 0 12px}th{text-align:left;background:#fff4f6;color:#444;font-size:10px;letter-spacing:.1em;text-transform:uppercase}th,td{padding:8px 10px;border-bottom:1px solid #f1e7e9}td:last-child,th:last-child{text-align:right}.total{margin-left:auto;width:min(100%,340px);padding:10px 12px;border-radius:12px;background:#fff5f7}.sum{display:flex;justify-content:space-between;margin:4px 0}.grand{border-top:1px solid #ef5f7d;padding-top:8px;margin-top:8px;font-size:18px;font-weight:bold;color:#ef5f7d}
.status{margin-top:10px;padding:8px 10px;border-radius:10px;background:#f1f8f9;color:#4a7780}.foot{margin-top:10px;padding-top:8px;border-top:1px solid #eee;text-align:center;color:#777;font-size:11px}
@media(max-width:600px){body{padding:10px}.sheet{padding:22px 16px;border-radius:12px}.top{flex-direction:column}.right{text-align:left}.people{grid-template-columns:1fr;gap:10px}th,td{padding:9px 5px;font-size:11px}}
@media print{body{padding:0;background:#fff}.sheet{max-width:none;padding:12mm 14mm;border:0;border-radius:0;box-shadow:none}.top{padding-bottom:10px}.brand-logo{width:150px;max-height:58px;margin-bottom:8px}.people{break-inside:avoid}.total,.status,.foot{break-inside:avoid}@page{size:A4;margin:8mm}}
</style></head><body><main class="sheet">
<header class="top"><div><img class="brand-logo" src="/assets/logo/araina-logo-dark.png" alt="ARAINA — Empowering To Rise"><p><strong>${escapeHtml(COMPANY_INFO.name)}</strong><br><span class="muted">${escapeHtml(COMPANY_INFO.address)}<br>${escapeHtml(COMPANY_INFO.phone)}</span></p></div><div class="right"><div class="title">ORDER RECEIPT</div><div class="number">#${escapeHtml(order.orderNumber)}</div><div class="muted">${escapeHtml(formatDateTime(order.createdAt))}</div></div></header>
<section class="people"><div class="card"><p class="label">Ordered by</p><div class="person">${escapeHtml(order.orderedByName)}</div><div class="info">${escapeHtml(formatPhone(order.orderedByMobile || ""))}</div></div><div class="card"><p class="label">Ordered for · ${order.recipientType === "other" ? "Someone else" : "Myself"}</p><div class="person">${escapeHtml(recipient.name || order.deliveryRecipientName)}</div><div class="info">${escapeHtml(formatPhone(recipient.mobile || ""))}${recipient.alternateMobile ? ` · Alt: ${escapeHtml(formatPhone(recipient.alternateMobile))}` : ""}</div><div class="info">${addressHtml}</div></div></section>
<p class="label">Order details</p><table><thead><tr><th>Product</th><th>Package</th><th>Rate / box</th><th>Amount</th></tr></thead><tbody><tr><td><strong>${escapeHtml(item.product || "Araina Sanitary Pads")}</strong></td><td>${escapeHtml(getPackageLabel(item))}</td><td>${escapeHtml(formatCurrency(item.pricePerBox || 0))}</td><td>${escapeHtml(formatCurrency(item.subtotal || 0))}</td></tr></tbody></table>
<div class="total"><div class="sum"><span>Subtotal</span><strong>${escapeHtml(formatCurrency(order.subtotal))}</strong></div>${order.referralCodeUsed ? `<div class="sum"><span>Referral code used</span><strong>${escapeHtml(order.referralCodeUsed)}</strong></div>` : ""}${order.referralDiscount ? `<div class="sum"><span>Referral code discount</span><strong>−${escapeHtml(formatCurrency(order.referralDiscount))}</strong></div>` : ""}${order.pointsRedeemed ? `<div class="sum"><span>Wallet points redeemed</span><strong>−${escapeHtml(formatCurrency(order.pointsRedeemed))}</strong></div>` : ""}${order.deliveryMethod === "courier" ? `<div class="sum"><span>Courier charges</span><strong>${deliveryCharges > 0 ? escapeHtml(formatCurrency(deliveryCharges)) : "Free delivery"}</strong></div>` : ""}<div class="sum grand"><span>Amount paid</span><span>${escapeHtml(formatCurrency(order.total))}</span></div></div>
${order.deliveryMethod === "courier" ? `<div class="status">The parcel will be delivered by courier within 4-5 days.</div>` : ""}
<div class="status"><strong>Delivery method:</strong> ${escapeHtml(getDeliveryMethodLabel(order.deliveryMethod))} · <strong>Order status:</strong> ${escapeHtml(order.orderStatus)} · <strong>Payment:</strong> ${escapeHtml(paymentStatus)}</div>
${paymentDetails}
<footer class="foot">Thank you for choosing Araina. For assistance, contact ${escapeHtml(COMPANY_INFO.phone)}.<br>${escapeHtml(paymentFooter)}</footer>
</main><script>window.addEventListener("load",()=>window.print())</script></body></html>`;
};

const addressFieldSpecs = [
  ["houseNumber", "House / flat number", true, 100],
  ["building", "Building / apartment", false, 100],
  ["street", "Street / road", true, 255],
  ["area", "Area / locality", true, 100],
  ["landmark", "Nearby landmark", false, 100],
  ["village", "Village", false, 100],
  ["city", "City / town", true, 100],
  ["district", "District", true, 100],
  ["state", "State", true, 100],
  ["pinCode", "PIN code", true, 6],
];

const OrdersPage = () => {
  const paymentStatus = new URLSearchParams(window.location.search).get("payment");
  const paymentOrderNumber = new URLSearchParams(window.location.search).get("order");
  const paymentAttemptId = new URLSearchParams(window.location.search).get("attempt");
  const paymentReturnReady = useRef(!paymentStatus);
  const paymentReturnNavigationStarted = useRef(false);
  const [activeTab, setActiveTab] = useState(
    paymentStatus === "success" ||
      new URLSearchParams(window.location.search).get("tab") === "order-history"
      ? "order-history"
      : "place-order",
  );
  const [user, setUser] = useState(null);
  const [paymentConfig, setPaymentConfig] = useState({ enabled: false });
  const [paymentFeedback, setPaymentFeedback] = useState("");
  const [paymentFailed, setPaymentFailed] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState(null);
  const [recentOrderNumber, setRecentOrderNumber] = useState(
    paymentStatus === "success" ? paymentOrderNumber : null,
  );
  const [catalog, setCatalog] = useState([]);
  const [orders, setOrders] = useState([]);
  const [referralCode, setReferralCode] = useState("");
  const [referralCodeOwnerName, setReferralCodeOwnerName] = useState("");
  const [validatedReferralCode, setValidatedReferralCode] = useState("");
  const [redeemPoints, setRedeemPoints] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [selectedBoxes, setSelectedBoxes] = useState("");
  const [deliveryMethod, setDeliveryMethod] = useState("courier");
  const [recipientType, setRecipientType] = useState("self");
  const [recipient, setRecipient] = useState(blankRecipient);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const product = catalog.find((item) => item.id === selectedProductId);
  const selectedTier = product?.quantities.find(
    (item) => item.boxes === Number(selectedBoxes),
  );
  const subtotal = selectedTier
    ? selectedTier.boxes * selectedTier.pricePerBox
    : 0;
  const normalizedReferralCode = referralCode.trim().toUpperCase();
  const validReferralCode =
    normalizedReferralCode &&
    validatedReferralCode === normalizedReferralCode;
  const referralDiscount = validReferralCode
    ? selectedTier?.boxes * 5 || 0
    : 0;
  const referralPoints = Number(user?.profile?.referralPoints) || 0;
  const deliveryCharges = getCourierDeliveryCharges(
    deliveryMethod,
    selectedTier?.boxes || 0,
  );
  const pointsRedeemed = Math.min(
    Number.isFinite(Number(redeemPoints)) ? Math.max(0, Number(redeemPoints)) : 0,
    referralPoints,
    Math.max(0, subtotal - referralDiscount + deliveryCharges),
  );
  const discount = referralDiscount + pointsRedeemed;
  const total = subtotal - discount + deliveryCharges;
  const orderRecipientType = deliveryMethod === "hand" ? "self" : recipientType;

  const loadOrderData = useCallback(async () => {
    const [
      account,
      availableProducts,
      orderHistory,
      paymentOptions,
    ] = await Promise.all([
      requestPortalJson("/api/auth/me"),
      requestPortalJson("/api/orders/catalog"),
      requestPortalJson("/api/orders"),
      requestPortalJson("/api/orders/payment-config"),
    ]);
    if (
      !account ||
      !Array.isArray(availableProducts) ||
      !Array.isArray(orderHistory) ||
      !paymentOptions ||
      typeof paymentOptions !== "object"
    ) {
      throw new Error(
        "We couldn’t load your order information. Please refresh and try again.",
      );
    }
    setUser(account);
    if (
      account.profile?.referralCodeUsedForOrder &&
      account.profile.referredByCode
    ) {
      const savedReferralCode = account.profile.referredByCode.toUpperCase();
      setReferralCode(savedReferralCode);
      setValidatedReferralCode(savedReferralCode);
      try {
        const referralDetails = await requestPortalJson(
          "/api/orders/validate-referral",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ referralCode: savedReferralCode }),
          },
        );
        if (referralDetails.valid && typeof referralDetails.referrerName === "string") {
          setReferralCodeOwnerName(referralDetails.referrerName);
        }
      } catch (referralError) {
        setFieldErrors((current) => ({
          ...current,
          referralCode: getPortalErrorMessage(
            referralError,
            "We couldn’t load the referral code owner.",
          ),
        }));
      }
    }
    setCatalog(availableProducts);
    setOrders(orderHistory);
    setPaymentConfig(paymentOptions);
    const params = new URLSearchParams(window.location.search);
    if (params.get("payment") === "success") {
      const verifiedOrder = orderHistory.find(
        (order) =>
          order.orderNumber === params.get("order") &&
          order.paymentStatus === "success",
      );
      if (verifiedOrder) {
        setActiveTab("order-history");
        setRecentOrderNumber(verifiedOrder.orderNumber);
        setPaymentFeedback(
          "Order placed successfully — payment successful.",
        );
      } else {
        const latestSuccessfulOrder = orderHistory.find(
          (order) => order.paymentStatus === "success",
        );
        if (latestSuccessfulOrder) {
          setActiveTab("order-history");
          setRecentOrderNumber(latestSuccessfulOrder.orderNumber);
          setPaymentFeedback(
            "Order placed successfully — payment successful.",
          );
        } else {
          setPaymentFeedback(
            "We’re still confirming your payment. Your order will appear here once it’s verified. Please don’t pay again yet.",
          );
        }
      }
    }
    const initialProduct = availableProducts[0];
    if (initialProduct) {
      setSelectedProductId(initialProduct.id);
      setSelectedBoxes(String(initialProduct.quantities[0]?.boxes || ""));
    }
    const address = account.address || {};
    setRecipient({
      fullName: account.profile?.fullName || "",
      mobile: account.mobile || "",
      alternateMobile: account.profile?.alternateMobile || "",
      address: Object.fromEntries(
        Object.keys(blankRecipient.address).map((key) => [
          key,
          address[key] || "",
        ]),
      ),
    });
    if (params.get("payment") === "failed") {
      const savedDraft = sessionStorage.getItem("araina-payment-draft");
      if (savedDraft) {
        try {
          const draft = JSON.parse(savedDraft);
          if (draft && typeof draft === "object") {
            if (typeof draft.selectedProductId === "string") {
              setSelectedProductId(draft.selectedProductId);
            }
            if (typeof draft.selectedBoxes === "string") {
              setSelectedBoxes(draft.selectedBoxes);
            }
            if (
              !account.profile?.referralCodeUsedForOrder &&
              typeof draft.referralCode === "string"
            ) {
              setReferralCode(draft.referralCode);
            }
            if (typeof draft.redeemPoints === "string") {
              setRedeemPoints(draft.redeemPoints);
            }
            if (["hand", "courier"].includes(draft.deliveryMethod)) {
              setDeliveryMethod(draft.deliveryMethod);
            }
            if (["self", "other"].includes(draft.recipientType)) {
              setRecipientType(draft.recipientType);
            }
            if (draft.recipient && typeof draft.recipient === "object") {
              setRecipient({
                ...blankRecipient,
                ...draft.recipient,
                address: {
                  ...blankRecipient.address,
                  ...draft.recipient.address,
                },
              });
            }
          }
        } catch {
          setError("Your previous order details could not be restored. Please check the form.");
        }
        sessionStorage.removeItem("araina-payment-draft");
      }
    } else if (params.has("payment")) {
      sessionStorage.removeItem("araina-payment-draft");
    }
  }, []);

  useEffect(() => {
    const restorePaymentResult = () => {
      if (paymentReturnNavigationStarted.current) return;

      const savedReturnUrl = sessionStorage.getItem(paymentReturnUrlKey);
      if (!savedReturnUrl) return;

      const returnUrl = new URL(savedReturnUrl, window.location.origin);
      if (
        returnUrl.origin !== window.location.origin ||
        returnUrl.pathname !== "/portal/orders"
      ) {
        sessionStorage.removeItem(paymentReturnUrlKey);
        return;
      }

      const targetUrl = `${returnUrl.pathname}${returnUrl.search}${returnUrl.hash}`;
      sessionStorage.removeItem(paymentReturnUrlKey);
      window.location.replace(targetUrl);
    };

    restorePaymentResult();
    window.addEventListener("pageshow", restorePaymentResult);
    return () => window.removeEventListener("pageshow", restorePaymentResult);
  }, []);

  useEffect(() => {
    if (!paymentStatus || paymentReturnNavigationStarted.current) return;

    if (paymentStatus === "success") {
      paymentReturnReady.current = true;
      setActiveTab("order-history");
      setRecentOrderNumber(paymentOrderNumber);
      return;
    }

    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (
      sessionStorage.getItem(normalizedPaymentReturnUrlKey) === currentUrl
    ) {
      sessionStorage.removeItem(normalizedPaymentReturnUrlKey);
      sessionStorage.removeItem(paymentHistoryLengthKey);
      paymentReturnReady.current = true;
      return;
    }

    const checkoutHistoryLength = Number(
      sessionStorage.getItem(paymentHistoryLengthKey),
    );
    if (
      !sessionStorage.getItem("araina-payment-draft") ||
      !Number.isInteger(checkoutHistoryLength) ||
      checkoutHistoryLength < 1
    ) {
      paymentReturnReady.current = true;
      return;
    }

    const historyDelta = checkoutHistoryLength - window.history.length;
    if (historyDelta >= 0) {
      paymentReturnReady.current = true;
      return;
    }

    paymentReturnReady.current = false;
    paymentReturnNavigationStarted.current = true;
    sessionStorage.setItem(paymentReturnUrlKey, currentUrl);
    sessionStorage.setItem(normalizedPaymentReturnUrlKey, currentUrl);
    window.history.go(historyDelta);
  }, [paymentStatus]);

  useEffect(() => {
    if (!paymentReturnReady.current) return;

    loadOrderData()
      .catch((loadError) =>
        setError(
          getPortalErrorMessage(
            loadError,
            "We couldn’t load your orders. Please refresh and try again.",
          ),
        ),
      )
      .finally(() => setIsLoading(false));
  }, [loadOrderData]);

  useEffect(() => {
    if (
      isLoading ||
      activeTab !== "order-history" ||
      paymentStatus !== "success" ||
      !recentOrderNumber
    ) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      document
        .getElementById(`order-${recentOrderNumber}`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isLoading, activeTab, paymentStatus, recentOrderNumber, orders]);

  useEffect(() => {
    if (!paymentStatus) return;

    const messages = {
      success: "Your payment is being confirmed.",
      failed:
        "Your payment could not be completed, so your order was not placed. Please try again.",
      pending:
        "Your payment is still being confirmed. Please don’t pay again yet; check your order history shortly.",
      verification_failed:
        "We couldn’t confirm your payment yet, so your order is not marked as paid. If your account was charged, please contact Araina support before trying again.",
    };
    setPaymentFeedback(
      messages[paymentStatus] ||
        "We couldn’t confirm your payment yet. Please check your order history or contact Araina support.",
    );
    setPaymentFailed(paymentStatus === "failed");
  }, [paymentStatus]);

  useEffect(() => {
    if (isLoading || paymentStatus !== "pending" || !paymentAttemptId) return;
    let active = true;
    const retryPaymentVerification = async () => {
      for (let retry = 0; retry < 3; retry += 1) {
        if (!active) return;
        try {
          const result = await requestPortalJson(
            `/api/orders/payment-attempt/${encodeURIComponent(paymentAttemptId)}/verify`,
            { method: "POST" },
          );
          if (!active) return;
          if (result.status === "success") {
            const latestOrders = await requestPortalJson("/api/orders");
            if (!active) return;
            setOrders(latestOrders);
            setActiveTab("order-history");
            setRecentOrderNumber(result.orderNumber || null);
            setPaymentFeedback("Order placed successfully — payment successful.");
            setPaymentFailed(false);
            return;
          }
          if (result.status === "failed") {
            setPaymentFeedback(
              "Your payment could not be completed, so your order was not placed. Please try again.",
            );
            setPaymentFailed(true);
            return;
          }
          if (result.status !== "pending") return;
        } catch (retryError) {
          console.error("Could not retry PayU payment verification:", retryError);
        }
        if (retry < 2) {
          await new Promise((resolve) => window.setTimeout(resolve, 3000));
        }
      }
    };
    void retryPaymentVerification();
    return () => {
      active = false;
    };
  }, [isLoading, paymentAttemptId, paymentStatus]);

  useEffect(() => {
    let active = true;
    const refreshCatalog = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const latestCatalog = await requestPortalJson("/api/orders/catalog");
        if (active) setCatalog(latestCatalog);
      } catch (refreshError) {
        if (active) {
          setError(
            getPortalErrorMessage(
              refreshError,
              "We couldn’t refresh product availability. Please try again.",
            ),
          );
        }
      }
    };
    const refreshOnFocus = () => refreshCatalog();
    const timer = window.setInterval(refreshCatalog, 5000);
    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshOnFocus);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshOnFocus);
    };
  }, []);

  const changeRecipientType = (type) => {
    setRecipientType(type);
    setFieldErrors({});
    setError("");
    if (type === "self") {
      const address = user?.address || {};
      setRecipient({
        fullName: user?.profile?.fullName || "",
        mobile: user?.mobile || "",
        alternateMobile: user?.profile?.alternateMobile || "",
        address: Object.fromEntries(
          Object.keys(blankRecipient.address).map((key) => [
            key,
            address[key] || "",
          ]),
        ),
      });
    } else {
      setRecipient(blankRecipient);
    }
  };

  const changeRecipientField = (event) => {
    const { name, value } = event.target;
    setRecipient((current) => ({ ...current, [name]: value }));
    setFieldErrors((current) => ({ ...current, [name]: "" }));
    setError("");
  };

  const changeRecipientAddress = (event) => {
    const { name, value } = event.target;
    setRecipient((current) => ({
      ...current,
      address: {
        ...current.address,
        [name]:
          name === "pinCode" ? value.replace(/\D/g, "").slice(0, 6) : value,
      },
    }));
    setFieldErrors((current) => ({ ...current, [name]: "" }));
    setError("");
  };

  const validateRecipient = () => {
    if (orderRecipientType === "self") {
      const issues = {};
      if (!user?.profile?.fullName?.trim()) {
        issues.self = "Complete your profile before placing an order.";
      }
      if (!user?.mobile)
        issues.self = "Your account mobile number is unavailable.";
      if (!user?.address) {
        issues.self =
          deliveryMethod === "hand"
            ? "Add a delivery address to your profile before placing a hand-delivered order."
            : "Add a delivery address to your profile, or choose “Someone else”.";
      }
      setFieldErrors(issues);
      return Object.keys(issues).length === 0;
    }

    const issues = {};
    if (recipient.fullName.trim().length < 2)
      issues.fullName = "Enter the recipient's full name.";
    if (!isValidIndianPhone(recipient.mobile))
      issues.mobile = "Enter a valid 10-digit mobile number.";
    if (
      recipient.alternateMobile &&
      !isValidIndianPhone(recipient.alternateMobile)
    ) {
      issues.alternateMobile =
        "Enter a valid 10-digit alternate mobile number.";
    }
    for (const [field, label] of [
      ["houseNumber", "House / flat number"],
      ["street", "Street / road"],
      ["area", "Area / locality"],
      ["city", "City / town"],
      ["district", "District"],
      ["state", "State"],
    ]) {
      if (!recipient.address[field].trim())
        issues[field] = `${label} is required.`;
    }
    if (!isValidPIN(recipient.address.pinCode)) {
      issues.pinCode = "Enter a valid 6-digit PIN code.";
    }
    setFieldErrors(issues);
    return Object.keys(issues).length === 0;
  };

  const placeOrder = async (event) => {
    event.preventDefault();
    setError("");
    if (!selectedTier) {
      setError("Choose an available order quantity.");
      return;
    }
    if (
      referralCode.trim() &&
      validatedReferralCode !== referralCode.trim().toUpperCase()
    ) {
      setFieldErrors((current) => ({
        ...current,
        referralCode: "Enter a valid referral code or leave this field empty.",
      }));
      setError("Please check the referral code before placing your order.");
      return;
    }
    if (!validateRecipient()) return;
    if (!paymentConfig.enabled) {
      setError("PayU checkout is temporarily unavailable. Please try again later.");
      return;
    }
    setIsSubmitting(true);
    const draft = {
      selectedProductId,
      selectedBoxes,
      referralCode,
      redeemPoints,
      deliveryMethod,
      recipientType,
      recipient,
    };
    try {
      sessionStorage.removeItem(paymentReturnUrlKey);
      sessionStorage.removeItem(normalizedPaymentReturnUrlKey);
      sessionStorage.setItem(
        paymentHistoryLengthKey,
        String(window.history.length),
      );
      sessionStorage.setItem("araina-payment-draft", JSON.stringify(draft));
      const checkout = await requestPortalJson("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          boxes: selectedTier.boxes,
          recipientType: orderRecipientType,
          deliveryMethod,
          referralCode: referralCode.trim(),
          redeemPoints: pointsRedeemed,
          ...(orderRecipientType === "other" && {
            recipient: {
              fullName: recipient.fullName.trim(),
              mobile: recipient.mobile,
              alternateMobile: recipient.alternateMobile,
              address: Object.fromEntries(
                Object.entries(recipient.address).map(([key, value]) => [
                  key,
                  value.trim(),
                ]),
              ),
            },
          }),
        }),
      });
      const form = document.createElement("form");
      form.method = "POST";
      form.action = checkout.action;
      Object.entries(checkout.fields).forEach(([name, value]) => {
        const field = document.createElement("input");
        field.type = "hidden";
        field.name = name;
        field.value = String(value);
        form.appendChild(field);
      });
      document.body.appendChild(form);
      form.submit();
    } catch (submitError) {
      sessionStorage.removeItem("araina-payment-draft");
      sessionStorage.removeItem(paymentHistoryLengthKey);
      sessionStorage.removeItem(paymentReturnUrlKey);
      sessionStorage.removeItem(normalizedPaymentReturnUrlKey);
      const submitMessage = getPortalErrorMessage(
        submitError,
        "We couldn’t start PayU checkout. Please try again.",
      );
      if (
        referralCode.trim() &&
        /referral code|own referral|already used/i.test(submitMessage)
      ) {
        setFieldErrors((current) => ({
          ...current,
          referralCode: submitMessage,
        }));
      }
      setError(
        submitMessage,
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const orderedByName =
    user?.profile?.fullName?.trim() || "Profile name required";
  const orderedByMobile = user?.mobile
    ? formatPhone(user.mobile)
    : "Mobile unavailable";
  const recipientPreview =
    orderRecipientType === "self"
      ? {
          name: user?.profile?.fullName,
          mobile: user?.mobile,
          alternateMobile: user?.profile?.alternateMobile,
          address: user?.address,
        }
      : {
          name: recipient.fullName,
          mobile: recipient.mobile,
          alternateMobile: recipient.alternateMobile,
          address: recipient.address,
        };

  const downloadReceipt = (order) => {
    const invoiceWindow = window.open("", "_blank");
    if (!invoiceWindow) {
      setError("Allow pop-ups to download or print your receipt.");
      return;
    }
    invoiceWindow.opener = null;
    invoiceWindow.document.open();
    invoiceWindow.document.write(getInvoiceHtml(order));
    invoiceWindow.document.close();
  };

  const currentAddressLines = getAddressLines(recipientPreview.address);

  return (
    <PortalLayout showHeader isAuthenticated>
      <div className="mx-auto w-full max-w-6xl">
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-araina-pink">
            Araina member portal
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-araina-black">
            Orders
          </h1>
          <p className="mt-2 text-sm text-araina-black/60">
            Place an order for yourself or arrange delivery for someone else.
          </p>
        </motion.div>

        <div className="mt-7 flex gap-5 border-b border-araina-pink/10">
          {[
            ["place-order", "Place an order"],
            ["order-history", "Order history"],
          ].map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`border-b-2 px-1 py-3 text-xs font-semibold uppercase tracking-wider transition ${
                activeTab === tab
                  ? "border-araina-pink text-araina-pink"
                  : "border-transparent text-araina-black/55 hover:text-araina-black"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {error && (
          <div
            role="alert"
            className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
          >
            {error}
            {error.toLowerCase().includes("profile") && (
              <button
                type="button"
                onClick={() => window.location.assign("/portal/profile")}
                className="ml-2 font-semibold underline"
              >
                Complete profile
              </button>
            )}
          </div>
        )}

        {isLoading ? (
          <div className="flex items-center justify-center gap-3 py-24 text-sm text-araina-black/60">
            <LoaderCircle className="animate-spin text-araina-pink" />
            Loading products and your profile…
          </div>
        ) : activeTab === "place-order" ? (
          <form
            onSubmit={(event) => event.preventDefault()}
            className="mt-6 space-y-6"
          >
            {paymentFeedback && (
              <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                {paymentFeedback}
              </div>
            )}
            {!catalog.length ? (
              <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
                No orderable products are configured yet. Add an active product,
                and pricing tiers in the database before placing orders.
              </section>
            ) : (
              <>
                <section className="rounded-2xl border border-araina-pink/15 bg-white p-5 shadow-sm sm:p-7">
                  <div className="mb-5 flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-araina-pink/10 text-araina-pink">
                      <PackageCheck size={19} />
                    </span>
                    <div>
                      <h2 className="font-semibold text-araina-black">
                        Choose your product
                      </h2>
                      <p className="mt-1 text-xs text-araina-black/55">
                        Product name is fixed. Select an available quantity.
                      </p>
                    </div>
                  </div>
                  <div className="rounded-xl bg-araina-pink/[0.04] p-4">
                    <p className="text-[10px] font-semibold uppercase tracking-widest text-araina-pink">
                      Product
                    </p>
                    <p className="mt-1 text-lg font-semibold text-araina-black">
                      {product?.name}
                    </p>
                    <p className="mt-1 text-sm text-araina-black/55">
                      {product?.description}
                    </p>
                  </div>

                  <fieldset className="mt-6">
                    <legend className="mb-3 text-xs font-semibold uppercase tracking-wider text-araina-black/75">
                      Choose a pack{" "}
                      <span className="text-araina-pink">*</span>
                    </legend>
                    <p className="mb-4 rounded-xl border border-araina-pink/15 bg-araina-pink/[0.04] px-4 py-3 text-center text-sm font-semibold text-araina-black">
                      1 box = 6 XL (280mm) + 4 XXL (330mm) = 10 Pads
                    </p>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      {product?.quantities.map((tier) => {
                        const pack = PRODUCT_CONFIG.quantities.find(
                          (option) => option.boxes === tier.boxes,
                        );
                        return (
                        <button
                          type="button"
                          key={tier.boxes}
                          onClick={() => setSelectedBoxes(String(tier.boxes))}
                          className={`min-w-0 rounded-xl border-2 p-3 text-left transition sm:p-4 ${
                            Number(selectedBoxes) === tier.boxes
                              ? "border-araina-pink bg-araina-pink/[0.04] shadow-md shadow-araina-pink/5"
                              : "border-araina-pink/10 hover:border-araina-pink/40"
                          }`}
                        >
                          <img
                            src={pack?.image || PRODUCT_CONFIG.image}
                            alt={tier.packName || pack?.packName || "Araina pack"}
                            className="mb-3 h-24 w-full rounded-lg bg-araina-pink/[0.04] object-contain sm:h-32"
                          />
                          <span className="block text-sm font-bold text-araina-black sm:text-base">
                            {tier.packName || pack?.packName}
                          </span>
                          <span className="mt-1 block text-sm font-semibold text-araina-black sm:text-base">
                            {tier.boxes} {tier.boxes === 1 ? "Box" : "Boxes"}
                          </span>
                          <span className="mt-3 block text-xs text-araina-black/50 line-through">
                            MRP {formatCurrency(tier.mrp)}
                          </span>
                          <span className="mt-1 block text-xs text-araina-black/65">
                            Discount {formatCurrency(tier.discount)}
                          </span>
                          <span className="mt-1 block text-xs text-green-700">
                            Upto {Math.round(tier.discountPercentage)}% Off
                          </span>
                          <span className="mt-2 block text-sm font-bold text-araina-pink sm:text-base">
                            {formatCurrency(tier.executiveRate)}
                          </span>
                        </button>
                        );
                      })}
                    </div>
                  </fieldset>
                </section>

                <section className="rounded-2xl border border-araina-blue/15 bg-white p-5 shadow-sm sm:p-7">
                  <div className="mb-5 flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-araina-blue/10 text-araina-blue">
                      <UserRound size={19} />
                    </span>
                    <div>
                      <h2 className="font-semibold text-araina-black">
                        Order and delivery details
                      </h2>
                      <p className="mt-1 text-xs text-araina-black/55">
                        The order is placed by you. Choose who should receive
                        it.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="rounded-xl border border-araina-blue/10 bg-araina-blue/[0.04] p-4">
                      <p className="text-[10px] font-semibold uppercase tracking-widest text-araina-blue">
                        Ordered by · account holder
                      </p>
                      <p className="mt-2 font-semibold text-araina-black">
                        {orderedByName}
                      </p>
                      <p className="mt-1 text-sm text-araina-black/60">
                        {orderedByMobile}
                      </p>
                    </div>
                    <div className="flex items-center rounded-xl border border-araina-blue/10 bg-araina-blue/[0.04] p-4">
                      <p className="text-xs leading-5 text-araina-black/60">
                        The purchaser details come from your profile and are
                        stored separately from delivery recipient details.
                      </p>
                    </div>
                  </div>

                  <fieldset className="mt-6">
                    <legend className="mb-3 text-xs font-semibold uppercase tracking-wider text-araina-black/75">
                      Delivery method
                    </legend>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {[
                        ["hand", "By Hand"],
                        ["courier", "Courier"],
                      ].map(([method, label]) => (
                        <label
                          key={method}
                          className={`flex cursor-pointer gap-3 rounded-xl border-2 p-4 transition ${
                            deliveryMethod === method
                              ? "border-araina-pink bg-araina-pink/[0.035]"
                              : "border-araina-pink/10 hover:border-araina-pink/35"
                          }`}
                        >
                          <input
                            type="radio"
                            name="deliveryMethod"
                            value={method}
                            checked={deliveryMethod === method}
                            onChange={() => {
                              setDeliveryMethod(method);
                              setFieldErrors({});
                              setError("");
                            }}
                            className="mt-1 accent-araina-pink"
                          />
                          <span className="text-sm font-semibold text-araina-black">
                            {label}
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>

                  {deliveryMethod === "courier" && (
                    <>
                      <fieldset className="mt-6">
                        <legend className="mb-3 text-xs font-semibold uppercase tracking-wider text-araina-black/75">
                          Who is this order for?
                        </legend>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          {[
                            [
                              "self",
                              "Myself",
                              "Deliver to the name and saved address in my profile.",
                            ],
                            [
                              "other",
                              "Someone else",
                              "Enter their recipient and delivery details.",
                            ],
                          ].map(([type, label, description]) => (
                            <label
                              key={type}
                              className={`flex cursor-pointer gap-3 rounded-xl border-2 p-4 transition ${
                                recipientType === type
                                  ? "border-araina-pink bg-araina-pink/[0.035]"
                                  : "border-araina-pink/10 hover:border-araina-pink/35"
                              }`}
                            >
                              <input
                                type="radio"
                                name="recipientType"
                                value={type}
                                checked={recipientType === type}
                                onChange={() => changeRecipientType(type)}
                                className="mt-1 accent-araina-pink"
                              />
                              <span>
                                <span className="block text-sm font-semibold text-araina-black">
                                  {label}
                                </span>
                                <span className="mt-1 block text-xs leading-5 text-araina-black/55">
                                  {description}
                                </span>
                              </span>
                            </label>
                          ))}
                        </div>
                      </fieldset>

                      {fieldErrors.self && (
                        <p
                          role="alert"
                          className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700"
                        >
                          {fieldErrors.self}
                          {user?.profile?.fullName && !user?.address && (
                            <button
                              type="button"
                              onClick={() =>
                                window.location.assign("/portal/profile")
                              }
                              className="ml-2 font-semibold underline"
                            >
                              Add an address
                            </button>
                          )}
                        </p>
                      )}

                      {recipientType === "other" && (
                        <div className="mt-6 space-y-6">
                          <div>
                            <h3 className="text-sm font-semibold text-araina-black">
                              Recipient information
                            </h3>
                            <p className="mt-1 text-xs text-araina-black/55">
                              These details will be saved with this order only.
                            </p>
                            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                              {[
                                [
                                  "fullName",
                                  "Recipient full name",
                                  true,
                                  "text",
                                ],
                                ["mobile", "Recipient mobile", true, "tel"],
                                [
                                  "alternateMobile",
                                  "Alternate mobile",
                                  false,
                                  "tel",
                                ],
                              ].map(([name, label, required, type]) => (
                                <label
                                  key={name}
                                  className="min-w-0 text-xs font-semibold text-araina-black/75"
                                >
                                  {label}
                                  {required ? (
                                    <span className="ml-1 text-araina-pink">
                                      *
                                    </span>
                                  ) : (
                                    <span className="ml-2 font-normal text-araina-black/45">
                                      Optional
                                    </span>
                                  )}
                                  <input
                                    className={`${inputClass} mt-2 ${fieldErrors[name] ? "border-red-300 bg-red-50" : ""}`}
                                    type={type}
                                    inputMode={
                                      type === "tel" ? "tel" : undefined
                                    }
                                    autoComplete={
                                      name === "fullName" ? "name" : "tel"
                                    }
                                    maxLength={name === "fullName" ? 255 : 20}
                                    required={required}
                                    value={recipient[name]}
                                    onChange={changeRecipientField}
                                    name={name}
                                    placeholder={label}
                                  />
                                  {fieldErrors[name] && (
                                    <span className="mt-1 block font-normal text-red-600">
                                      {fieldErrors[name]}
                                    </span>
                                  )}
                                </label>
                              ))}
                            </div>
                          </div>

                          <div>
                            <h3 className="text-sm font-semibold text-araina-black">
                              Recipient delivery address
                            </h3>
                            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                              {addressFieldSpecs.map(
                                ([name, label, required, maxLength]) => (
                                  <label
                                    key={name}
                                    className="min-w-0 text-xs font-semibold text-araina-black/75"
                                  >
                                    {label}
                                    {required && (
                                      <span className="ml-1 text-araina-pink">
                                        *
                                      </span>
                                    )}
                                    <input
                                      className={`${inputClass} mt-2 ${fieldErrors[name] ? "border-red-300 bg-red-50" : ""}`}
                                      name={name}
                                      maxLength={maxLength}
                                      required={required}
                                      autoComplete={
                                        name === "pinCode"
                                          ? "postal-code"
                                          : undefined
                                      }
                                      inputMode={
                                        name === "pinCode"
                                          ? "numeric"
                                          : undefined
                                      }
                                      value={recipient.address[name]}
                                      onChange={changeRecipientAddress}
                                      placeholder={label}
                                    />
                                    {fieldErrors[name] && (
                                      <span className="mt-1 block font-normal text-red-600">
                                        {fieldErrors[name]}
                                      </span>
                                    )}
                                  </label>
                                ),
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </section>

                <section className="rounded-2xl border border-araina-pink/15 bg-white p-5 shadow-sm sm:p-7">
                  <h2 className="font-semibold uppercase tracking-wider text-araina-black">
                    Referral and rewards
                  </h2>
                  <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="text-xs font-semibold uppercase tracking-wider text-araina-black/75">
                      Referral code <span className="font-normal normal-case">(optional)</span>
                      <input
                        type="text"
                        value={referralCode}
                        readOnly={Boolean(user?.profile?.referralCodeUsedForOrder)}
                        onChange={(event) => {
                          setReferralCode(event.target.value.toUpperCase());
                          setReferralCodeOwnerName("");
                          setValidatedReferralCode("");
                          setFieldErrors((current) => ({
                            ...current,
                            referralCode: undefined,
                          }));
                        }}
                        onBlur={async () => {
                          const code = referralCode.trim().toUpperCase();
                          if (!code) {
                            setValidatedReferralCode("");
                            return;
                          }
                          try {
                            const result = await requestPortalJson(
                              "/api/orders/validate-referral",
                              {
                                method: "POST",
                                headers: {
                                  "Content-Type": "application/json",
                                },
                                body: JSON.stringify({ referralCode: code }),
                              },
                            );
                            if (result.valid) {
                              setValidatedReferralCode(code);
                              setReferralCodeOwnerName(
                                typeof result.referrerName === "string"
                                  ? result.referrerName
                                  : "",
                              );
                              setFieldErrors((current) => ({
                                ...current,
                                referralCode: undefined,
                              }));
                            } else {
                              setReferralCodeOwnerName("");
                              setValidatedReferralCode("");
                              setFieldErrors((current) => ({
                                ...current,
                                referralCode: result.message,
                              }));
                            }
                          } catch (validationError) {
                            setReferralCodeOwnerName("");
                            setValidatedReferralCode("");
                            setFieldErrors((current) => ({
                              ...current,
                              referralCode:
                                getPortalErrorMessage(
                                  validationError,
                                  "We couldn’t validate this referral code.",
                                ),
                            }));
                          }
                        }}
                        placeholder="Enter referral code"
                        className={`${inputClass} mt-2`}
                      />
                      {user?.profile?.referralCodeUsedForOrder && (
                        <p className="mt-2 text-sm font-normal leading-5 normal-case tracking-normal text-araina-black/60">
                          Referral code owner:{" "}
                          <span className="font-medium text-araina-black">
                            {referralCodeOwnerName || "Araina member"}
                          </span>
                        </p>
                      )}
                      {fieldErrors.referralCode && (
                        <p className="mt-1 text-[11px] normal-case tracking-normal text-red-600">
                          {fieldErrors.referralCode}
                        </p>
                      )}
                    </label>
                    <label className="text-xs font-semibold uppercase tracking-wider text-araina-black/75">
                      Redeem wallet points
                      <div className="mt-2 flex gap-2">
                        <input
                          type="number"
                          min="0"
                          max={Math.min(
                            referralPoints,
                            Math.max(0, subtotal - referralDiscount + deliveryCharges),
                          )}
                          value={redeemPoints}
                          onChange={(event) =>
                            setRedeemPoints(
                              event.target.value.replace(/\D/g, "").slice(0, 6),
                            )
                          }
                          placeholder="0"
                          className={`${inputClass} flex-1`}
                        />
                        <span className="flex items-center rounded-lg border border-araina-pink/10 px-3 text-xs font-semibold normal-case text-araina-black/60">
                          {referralPoints} available
                        </span>
                      </div>
                    </label>
                  </div>
                </section>

                <section className="rounded-2xl border border-araina-pink/15 bg-gradient-to-br from-araina-pink/[0.04] to-araina-blue/[0.04] p-5 sm:p-7">
                  <h2 className="font-semibold uppercase tracking-wider text-araina-black">
                    Order summary
                  </h2>
                  <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2">
                    <div className="space-y-3 text-sm">
                      <p className="flex justify-between gap-4">
                        <span className="text-araina-black/60">Product</span>
                        <span className="text-right font-medium">
                          {product?.name || "—"}
                        </span>
                      </p>
                      <p className="flex justify-between gap-4">
                        <span className="text-araina-black/60">Quantity</span>
                        <span className="text-right font-medium">
                          {selectedTier
                            ? getPackageLabel({
                                boxes: selectedTier.boxes,
                                packageName:
                                  selectedTier.packName ||
                                  PRODUCT_CONFIG.quantities.find(
                                    (option) =>
                                      option.boxes === selectedTier.boxes,
                                  )?.packName,
                              })
                            : "Select quantity"}
                        </span>
                      </p>
                    </div>
                    <div className="rounded-xl border border-araina-pink/10 bg-white/80 p-4">
                      <p className="text-[10px] font-semibold uppercase tracking-widest text-araina-pink">
                        {recipientType === "self"
                          ? "Delivering to you"
                          : "Delivering to"}
                      </p>
                      <p className="mt-2 text-sm font-semibold text-araina-black">
                        {recipientPreview.name || "Recipient name"}
                      </p>
                      <p className="mt-1 text-xs text-araina-black/60">
                        {recipientPreview.mobile
                          ? formatPhone(recipientPreview.mobile)
                          : "Recipient mobile"}
                        {recipientPreview.alternateMobile
                          ? ` · Alt ${formatPhone(recipientPreview.alternateMobile)}`
                          : ""}
                      </p>
                      <div className="mt-2 flex gap-2 text-xs leading-5 text-araina-black/55">
                        <MapPin size={14} className="mt-0.5 shrink-0" />
                        <span>
                          {currentAddressLines.join(", ") || "Delivery address"}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="mt-5 space-y-3 border-t border-araina-pink/15 pt-4">
                    {deliveryMethod === "courier" && (
                      <>
                        <p className="flex justify-between text-sm">
                          <span className="text-araina-black/60">
                            Courier charges
                          </span>
                          <span className="font-semibold">
                            {deliveryCharges > 0
                              ? formatCurrency(deliveryCharges)
                              : "Free delivery"}
                          </span>
                        </p>
                        <p className="text-xs text-araina-black/60">
                          The parcel will be delivered by courier within 4-5 days.
                        </p>
                      </>
                    )}
                    {subtotal > 0 && (
                      <p className="flex justify-between text-sm">
                        <span className="text-araina-black/60">
                          Subtotal ({selectedTier?.boxes || 0} ×{" "}
                          {formatCurrency(selectedTier?.pricePerBox || 0)} per box)
                        </span>
                        <span className="font-semibold">
                          {formatCurrency(subtotal)}
                        </span>
                      </p>
                    )}
                    {referralDiscount > 0 && (
                      <p className="flex justify-between text-sm text-green-700">
                        <span>Referral code discount</span>
                        <span>−{formatCurrency(referralDiscount)}</span>
                      </p>
                    )}
                    {referralCode.trim() && referralDiscount > 0 && (
                      <p className="flex justify-between text-sm text-araina-black/60">
                        <span>Referral code used</span>
                        <span className="font-medium text-araina-black">
                          {referralCode.trim().toUpperCase()}
                        </span>
                      </p>
                    )}
                    {pointsRedeemed > 0 && (
                      <p className="flex justify-between text-sm text-green-700">
                        <span>Wallet points redeemed</span>
                        <span>−{formatCurrency(pointsRedeemed)}</span>
                      </p>
                    )}
                    <p className="flex justify-between border-t border-araina-pink/15 pt-3">
                      <span className="font-bold">Amount to pay</span>
                      <span className="text-xl font-bold text-araina-pink">
                        {formatCurrency(total)}
                      </span>
                    </p>
                    <p className="text-xs text-araina-black/50">
                      Pay securely through PayU. Your referral discount and wallet
                      points are applied to this order.
                    </p>
                  </div>
                </section>

                <div
                  aria-live="polite"
                  aria-busy={isSubmitting}
                  className="sticky bottom-3 z-20 flex flex-col gap-4 rounded-2xl border border-araina-pink/15 bg-white/95 p-4 shadow-[0_12px_40px_rgba(30,20,25,0.14)] backdrop-blur-md sm:bottom-5 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-5"
                >
                  <div className="flex items-center justify-between gap-4 sm:justify-start">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-araina-black/50">
                        Amount to pay
                      </p>
                      <p className="mt-0.5 text-2xl font-bold tracking-tight text-araina-pink">
                        {formatCurrency(total)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-araina-black/50">
                        Secure PayU checkout
                      </p>
                    </div>
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-araina-pink/10 text-araina-pink sm:hidden">
                      <ShoppingBag size={20} />
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={placeOrder}
                    disabled={isSubmitting || !selectedTier || !catalog.length}
                    className="group inline-flex min-h-14 w-full items-center justify-center gap-3 rounded-xl bg-gradient-to-r from-araina-pink to-[#e94f70] px-6 text-sm font-semibold uppercase tracking-[0.12em] text-white shadow-lg shadow-araina-pink/25 transition duration-200 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-araina-pink/30 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-araina-pink/25 disabled:cursor-not-allowed disabled:translate-y-0 disabled:from-araina-pink/50 disabled:to-araina-pink/50 disabled:shadow-none sm:w-auto sm:min-w-64"
                  >
                    {isSubmitting ? (
                      <>
                        <LoaderCircle size={19} className="animate-spin" />
                        Preparing payment…
                      </>
                    ) : (
                      <>
                        <ShoppingBag size={18} />
                        Continue to payment
                        <ArrowRight
                          size={18}
                          className="transition-transform group-hover:translate-x-1"
                        />
                      </>
                    )}
                  </button>
                </div>
              </>
            )}
          </form>
        ) : (
          <section className="mt-6 space-y-5">
            {paymentFeedback && (
              <div
                role="status"
                className={`rounded-xl border p-4 text-sm ${
                  receiptOrder
                    ? "border-green-200 bg-green-50 text-green-800"
                    : "border-amber-200 bg-amber-50 text-amber-900"
                }`}
              >
                {paymentFeedback}
                {paymentFailed && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab("place-order");
                      setPaymentFeedback("");
                      setPaymentFailed(false);
                    }}
                    className="ml-2 font-semibold underline"
                  >
                    Try again
                  </button>
                )}
              </div>
            )}

            {receiptOrder && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-araina-black/50 p-4">
                <section
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="payment-receipt-title"
                  className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl sm:p-8"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-widest text-araina-pink">
                        Payment confirmed
                      </p>
                      <h2
                        id="payment-receipt-title"
                        className="mt-2 text-2xl font-bold text-araina-black"
                      >
                        Your receipt
                      </h2>
                      <p className="mt-1 text-sm text-araina-black/60">
                        Order #{receiptOrder.orderNumber}
                      </p>
                      <p className="mt-1 text-sm text-araina-black/60">
                        Delivery method: {getDeliveryMethodLabel(receiptOrder.deliveryMethod)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReceiptOrder(null)}
                      className="rounded-lg px-3 py-2 text-sm font-semibold text-araina-black/60 hover:bg-araina-pink/5"
                      aria-label="Close receipt"
                    >
                      Close
                    </button>
                  </div>
                  <div className="mt-6 space-y-3 border-y border-araina-pink/10 py-5 text-sm">
                    {receiptOrder.items?.map((item, index) => (
                      <div
                        key={`${item.product}-${index}`}
                        className="flex justify-between gap-4"
                      >
                        <span>
                          {item.product} · {getPackageLabel(item)}
                        </span>
                        <strong>{formatCurrency(item.subtotal)}</strong>
                      </div>
                    ))}
                    <div className="flex justify-between text-araina-black/60">
                      <span>Subtotal</span>
                      <span>{formatCurrency(receiptOrder.subtotal)}</span>
                    </div>
                    {receiptOrder.referralDiscount > 0 && (
                      <div className="flex justify-between text-green-700">
                        <span>Referral code discount</span>
                        <span>−{formatCurrency(receiptOrder.referralDiscount)}</span>
                      </div>
                    )}
                    {receiptOrder.referralCodeUsed && (
                      <div className="flex justify-between text-araina-black/60">
                        <span>Referral code used</span>
                        <span className="font-medium text-araina-black">
                          {receiptOrder.referralCodeUsed}
                        </span>
                      </div>
                    )}
                    {receiptOrder.pointsRedeemed > 0 && (
                      <div className="flex justify-between text-green-700">
                        <span>Wallet points redeemed</span>
                        <span>−{formatCurrency(receiptOrder.pointsRedeemed)}</span>
                      </div>
                    )}
                    {receiptOrder.deliveryMethod === "courier" && (
                      <div className="flex justify-between text-araina-black/60">
                        <span>Courier charges</span>
                        <span>
                          {receiptOrder.deliveryCharges > 0
                            ? formatCurrency(receiptOrder.deliveryCharges)
                            : "Free delivery"}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-araina-pink/10 pt-3 text-base font-bold">
                      <span>
                        {receiptOrder.paymentStatus === "success" ? "Paid" : "Order total"}
                      </span>
                      <span className="text-araina-pink">
                        {formatCurrency(receiptOrder.total)}
                      </span>
                    </div>
                    <p className="text-xs text-araina-black/60">
                      Payment method: {getPaymentMethodLabel(receiptOrder.payment?.provider)}
                    </p>
                    {receiptOrder.deliveryMethod === "courier" && (
                      <p className="text-xs text-araina-black/60">
                        The parcel will be delivered by courier within 4-5 days.
                      </p>
                    )}
                    {receiptOrder.payment?.transactionId && (
                      <p className="break-all text-xs text-araina-black/60">
                        Payment reference: {receiptOrder.payment.transactionId}
                      </p>
                    )}
                    {receiptOrder.payment?.paidAt && (
                      <p className="text-xs text-araina-black/60">
                        Paid on: {formatDateTime(receiptOrder.payment.paidAt)}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadReceipt(receiptOrder)}
                    className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-araina-blue px-5 text-xs font-semibold uppercase tracking-wider text-white"
                  >
                    <Download size={16} /> Print or download receipt
                  </button>
                </section>
              </div>
            )}

            {orders.length ? (
              orders.map((order) => {
                const item = order.items?.[0];
                const isNewlyPlacedOrder =
                  paymentStatus === "success" &&
                  order.paymentStatus === "success" &&
                  order.orderNumber === recentOrderNumber;
                return (
                  <article
                    key={order.id}
                    id={`order-${order.orderNumber}`}
                    className={`rounded-2xl border bg-white p-5 shadow-sm sm:p-6 ${
                      isNewlyPlacedOrder
                        ? "border-2 border-araina-pink/40 bg-araina-pink/5 shadow-md shadow-araina-pink/10"
                        : "border-araina-pink/10"
                    }`}
                  >
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-xs font-semibold uppercase tracking-wider text-araina-pink">
                            Order #{order.orderNumber}
                          </p>
                          {isNewlyPlacedOrder && (
                            <span className="rounded-full bg-araina-pink/10 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-araina-pink">
                              Just placed
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-araina-black/50">
                          {formatDateTime(order.createdAt)}
                        </p>
                        <p className="mt-2 text-xs font-semibold text-araina-black/60">
                          Delivery method: {getDeliveryMethodLabel(order.deliveryMethod)}
                        </p>
                        <p className="mt-4 font-semibold text-araina-black">
                          {item?.product} · {getPackageLabel(item)}
                        </p>
                        <div className="mt-3 grid grid-cols-1 gap-x-8 gap-y-2 text-xs text-araina-black/60 sm:grid-cols-2">
                          <p>
                            <strong>Ordered by:</strong> {order.orderedByName} ·{" "}
                            {order.orderedByMobile
                              ? formatPhone(order.orderedByMobile)
                              : ""}
                          </p>
                          <p>
                            <strong>Ordered for:</strong>{" "}
                            {order.recipient?.name} ·{" "}
                            {order.recipient?.mobile
                              ? formatPhone(order.recipient.mobile)
                              : ""}
                          </p>
                          <p>
                            <strong>Delivery address:</strong>{" "}
                            {getAddressLines({
                              ...order.recipient?.address,
                              country: order.recipient?.country,
                            }).join(", ")}
                          </p>
                          <p>
                            <strong>Status:</strong> {order.orderStatus} ·{" "}
                            {getPaymentStatusLabel(order.paymentStatus)}
                          </p>
                          {order.payment?.provider && (
                            <p>
                              <strong>Payment method:</strong>{" "}
                              {getPaymentMethodLabel(order.payment.provider)}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-4 sm:flex-col sm:items-end">
                        <div className="text-right">
                          {order.deliveryCharges > 0 && (
                            <p className="text-xs text-araina-black/60">
                              Courier: {formatCurrency(order.deliveryCharges)}
                            </p>
                          )}
                          <p className="text-xl font-bold text-araina-pink">
                            {formatCurrency(order.total)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => downloadReceipt(order)}
                          className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-araina-blue/20 px-4 text-xs font-semibold text-araina-blue hover:bg-araina-blue/5"
                        >
                          <Download size={15} /> Bill
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })
            ) : (
              <div className="rounded-2xl border border-araina-pink/10 bg-white p-8 text-center">
                <PackageCheck
                  className="mx-auto text-araina-pink/60"
                  size={32}
                />
                <p className="mt-3 font-semibold text-araina-black">
                  No orders yet
                </p>
                <p className="mt-1 text-sm text-araina-black/55">
                  Your placed orders will appear here.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab("place-order")}
                  className="mt-5 rounded-lg bg-araina-pink px-5 py-3 text-xs font-semibold uppercase tracking-wider text-white"
                >
                  Place an order
                </button>
              </div>
            )}
          </section>
        )}
      </div>
    </PortalLayout>
  );
};

export default OrdersPage;
