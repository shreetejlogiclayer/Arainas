import nodemailer from "nodemailer";
import { getPaymentProof } from "./paymentProofService.js";

const recipientEmail = "care@arainas.com";
const orderNotificationEmail = "arainapayments@gmail.com";
let transporter;

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });

const formatCurrency = (amount) =>
  `₹${Number(amount).toLocaleString("en-IN")}`;

const getPackageLabel = (item) => {
  const boxes = item.quantityBoxes ?? item.boxes ?? 0;
  const packageName = item.packageName || item.sizeSnapshot;
  return packageName
    ? `${packageName} · ${boxes} ${boxes === 1 ? "Box" : "Boxes"}`
    : `${boxes} ${boxes === 1 ? "Box" : "Boxes"}`;
};

const getTransporter = () => {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASS || !process.env.EMAIL_FROM) {
    const error = new Error("Order email delivery is not configured.");
    error.status = 503;
    throw error;
  }

  if (!transporter) {
    const port = Number(SMTP_PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      const error = new Error("Order email delivery is not configured.");
      error.status = 503;
      throw error;
    }
    transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
    });
  }
  return transporter;
};

export const sendQrOrderEmail = async (order, proofStorageKey) => {
  const mailer = getTransporter();
  const proof = await getPaymentProof(proofStorageKey);
  const deliveryCharges = order.deliveryCharges || 0;
  const itemRows = order.items
    .map(
      (item) =>
        `<tr><td style="padding:12px;border-bottom:1px solid #f1e7e9">${escapeHtml(item.productNameSnapshot)}</td><td style="padding:12px;border-bottom:1px solid #f1e7e9">${escapeHtml(getPackageLabel(item))}</td><td style="padding:12px;border-bottom:1px solid #f1e7e9;text-align:right">${formatCurrency(item.subtotal)}</td></tr>`,
    )
    .join("");
  const address = order.deliveryAddress;
  const addressText = [
    address.houseNumber,
    address.building,
    address.street,
    address.area,
    address.landmark,
    address.village,
    address.city,
    address.district,
    address.state,
    address.pinCode,
    address.country,
  ]
    .filter(Boolean)
    .join(", ");
  const attachmentName = `payment-proof-${order.orderNumber}${proof.contentType === "image/png" ? ".png" : proof.contentType === "image/webp" ? ".webp" : ".jpg"}`;

  await mailer.sendMail({
    from: process.env.EMAIL_FROM,
    to: recipientEmail,
    subject: `New QR payment order ${order.orderNumber}`,
    text: [
      `New order ${order.orderNumber}`,
      `Payment method: By QR code`,
      `Payment status: ${order.paymentStatus}`,
      `Ordered by: ${order.orderedByName}`,
      `Delivery method: ${order.deliveryMethod === "hand" ? "By Hand" : "Courier"}`,
      `Mobile: ${order.orderedByMobile || "Not provided"}`,
      `Recipient: ${order.deliveryRecipientName}`,
      `Delivery address: ${addressText}`,
      ...order.items.map(
        (item) =>
          `${item.productNameSnapshot} — ${getPackageLabel(item)}: ${formatCurrency(item.subtotal)}`,
      ),
      `Subtotal: ${formatCurrency(order.subtotal)}`,
      ...(order.referralCodeUsed
        ? [`Referral code used: ${order.referralCodeUsed}`]
        : []),
      ...(order.referralDiscount
        ? [`Referral code discount: -${formatCurrency(order.referralDiscount)}`]
        : []),
      ...(order.pointsRedeemed
        ? [`Wallet points redeemed: -${formatCurrency(order.pointsRedeemed)}`]
        : []),
      ...(deliveryCharges > 0
        ? [`Courier charges: ${formatCurrency(deliveryCharges)}`]
        : []),
      `Order total: ${formatCurrency(order.total)}`,
      "",
      "The payment screenshot is attached.",
    ].join("\n"),
    html: `<div style="font-family:Arial,sans-serif;color:#202020;line-height:1.55;max-width:760px;margin:auto"><div style="padding:24px;border-radius:16px;background:#fff5f7;border:1px solid #f1dce1"><p style="margin:0;color:#e94f70;font-size:12px;font-weight:bold;letter-spacing:2px">NEW PAYMENT SUBMISSION · BY QR CODE</p><h1 style="margin:8px 0 0;font-size:24px">Order ${escapeHtml(order.orderNumber)}</h1></div><h2 style="margin:24px 0 8px;font-size:16px">Customer and delivery</h2><table style="width:100%;border-collapse:collapse"><tr><td style="padding:6px 0;color:#777">Ordered by</td><td style="padding:6px 0"><strong>${escapeHtml(order.orderedByName)}</strong></td></tr><tr><td style="padding:6px 0;color:#777">Mobile</td><td style="padding:6px 0">${escapeHtml(order.orderedByMobile || "Not provided")}</td></tr><tr><td style="padding:6px 0;color:#777">Delivery method</td><td style="padding:6px 0"><strong>${order.deliveryMethod === "hand" ? "By Hand" : "Courier"}</strong></td></tr><tr><td style="padding:6px 0;color:#777">Recipient</td><td style="padding:6px 0">${escapeHtml(order.deliveryRecipientName)}</td></tr><tr><td style="padding:6px 0;color:#777">Delivery address</td><td style="padding:6px 0">${escapeHtml(addressText)}</td></tr><tr><td style="padding:6px 0;color:#777">Payment status</td><td style="padding:6px 0"><strong>Pending verification · By QR code</strong></td></tr></table><h2 style="margin:24px 0 8px;font-size:16px">Order summary</h2><table style="width:100%;border-collapse:collapse"><thead><tr style="background:#fff5f7;text-align:left"><th style="padding:12px">Product</th><th style="padding:12px">Package / quantity</th><th style="padding:12px;text-align:right">Amount</th></tr></thead><tbody>${itemRows}</tbody></table><div style="margin:16px 0 0 auto;max-width:340px"><p style="display:flex;justify-content:space-between"><span>Subtotal</span><strong>${formatCurrency(order.subtotal)}</strong></p>    ${order.referralCodeUsed ? `<p style="display:flex;justify-content:space-between"><span>Referral code used</span><strong>${escapeHtml(order.referralCodeUsed)}</strong></p>` : ""}${order.referralDiscount ? `<p style="display:flex;justify-content:space-between"><span>Referral code discount</span><strong>−${formatCurrency(order.referralDiscount)}</strong></p>` : ""}${order.pointsRedeemed ? `<p style="display:flex;justify-content:space-between"><span>Wallet points redeemed</span><strong>−${formatCurrency(order.pointsRedeemed)}</strong></p>` : ""}${deliveryCharges > 0 ? `<p style="display:flex;justify-content:space-between"><span>Courier charges</span><strong>${formatCurrency(deliveryCharges)}</strong></p>` : ""}<p style="display:flex;justify-content:space-between;padding-top:12px;border-top:1px solid #ef5f7d;color:#e94f70;font-size:18px"><strong>Amount to pay</strong><strong>${formatCurrency(order.total)}</strong></p></div><p style="padding:14px;background:#f1f8f9;border-radius:10px;color:#4a7780;font-size:13px">Payment screenshot attached. Please verify the payment before updating the payment status.</p></div>`,
    attachments: [
      {
        filename: attachmentName,
        content: proof.buffer,
        contentType: proof.contentType,
      },
    ],
  });
};

export const sendOrderConfirmationEmail = async (order) => {
  const mailer = getTransporter();
  const recipient = order.recipient || {};
  const addressText = [
    ...Object.values(recipient.address || {}),
    recipient.country,
  ]
    .filter(Boolean)
    .join(", ");
  const itemRows = order.items
    .map(
      (item) =>
        `<tr><td style="padding:12px;border-bottom:1px solid #f1e7e9">${escapeHtml(item.product)}</td><td style="padding:12px;border-bottom:1px solid #f1e7e9;text-align:center">${escapeHtml(getPackageLabel(item))}</td><td style="padding:12px;border-bottom:1px solid #f1e7e9;text-align:right">${formatCurrency(item.pricePerBox)}</td><td style="padding:12px;border-bottom:1px solid #f1e7e9;text-align:right">${formatCurrency(item.subtotal)}</td></tr>`,
    )
    .join("");
  const paymentReference = order.payment?.transactionId || "Not available";
  const paymentMethod =
    order.payment?.provider === "qr_code"
      ? "By QR code"
      : order.payment?.provider || "PayU";
  const orderDate = new Date(order.createdAt).toLocaleString("en-IN", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
  const paidAt = order.payment?.paidAt
    ? new Date(order.payment.paidAt).toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Kolkata",
      })
    : "Not available";
  const deliveryMethod =
    order.deliveryMethod === "hand" ? "By Hand" : "Courier";
  const courierFor =
    order.deliveryMethod === "courier"
      ? order.recipientType === "other"
        ? "Someone else"
        : "Myself"
      : null;
  const deliveryCharges = order.deliveryCharges || 0;
  const paymentRows = [
    ["Order date and time", orderDate],
    ["Payment status", order.paymentStatus],
    ["Payment method", paymentMethod],
    ["Payment reference", paymentReference],
    ["Paid at", paidAt],
  ]
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 0;color:#777;vertical-align:top">${escapeHtml(label)}</td><td style="padding:6px 0;text-align:right;overflow-wrap:anywhere">${escapeHtml(value)}</td></tr>`,
    )
    .join("");
  const customerRows = [
    ["Name", order.orderedByName],
    ["Mobile", order.orderedByMobile || "Not provided"],
    ["Delivery method", deliveryMethod],
    ...(courierFor ? [["Courier for", courierFor]] : []),
    ["Recipient", recipient.name || order.deliveryRecipientName],
    ["Recipient mobile", recipient.mobile || "Not provided"],
    ["Alternate mobile", recipient.alternateMobile || "Not provided"],
    ["Delivery address", addressText || "Not provided"],
  ]
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 0;color:#777;vertical-align:top">${escapeHtml(label)}</td><td style="padding:6px 0;text-align:right;overflow-wrap:anywhere">${escapeHtml(value)}</td></tr>`,
    )
    .join("");

  await mailer.sendMail({
    from: process.env.EMAIL_FROM,
    to: orderNotificationEmail,
    subject: `Payment Received for ${formatCurrency(order.total)}`,
    text: [
      `Payment received for order ${order.orderNumber}`,
      `Order date and time: ${orderDate}`,
      `Payment status: ${order.paymentStatus}`,
      `Payment method: ${paymentMethod}`,
      `Payment reference: ${paymentReference}`,
      `Paid at: ${paidAt}`,
      `Name: ${order.orderedByName}`,
      `Mobile: ${order.orderedByMobile || "Not provided"}`,
      `Delivery method: ${deliveryMethod}`,
      ...(courierFor ? [`Courier for: ${courierFor}`] : []),
      `Recipient: ${recipient.name || order.deliveryRecipientName}`,
      `Recipient mobile: ${recipient.mobile || "Not provided"}`,
      `Alternate mobile: ${recipient.alternateMobile || "Not provided"}`,
      `Delivery address: ${addressText}`,
      ...order.items.map(
        (item) =>
          `${item.product} — ${getPackageLabel(item)} at ${formatCurrency(item.pricePerBox)} per box: ${formatCurrency(item.subtotal)}`,
      ),
      `Subtotal: ${formatCurrency(order.subtotal)}`,
      ...(order.discount
        ? [`Total discount: -${formatCurrency(order.discount)}`]
        : []),
      ...(order.referralCodeUsed
        ? [`Referral code used: ${order.referralCodeUsed}`]
        : []),
      ...(order.referralDiscount
        ? [`Referral code discount: -${formatCurrency(order.referralDiscount)}`]
        : []),
      ...(order.pointsRedeemed
        ? [`Wallet points redeemed: -${formatCurrency(order.pointsRedeemed)}`]
        : []),
      ...(deliveryCharges > 0
        ? [`Courier charges: ${formatCurrency(deliveryCharges)}`]
        : []),
      `Total amount: ${formatCurrency(order.total)}`,
      `Order status: ${order.orderStatus}`,
    ].join("\n"),
    html: `<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style type="text/css">@media only screen and (max-width:600px){.email-container{width:100%!important}.email-column{display:block!important;width:100%!important;max-width:100%!important;padding:0 0 14px!important;box-sizing:border-box!important}.email-card{padding:16px!important}.details-table th,.details-table td{padding:7px 4px!important;font-size:11px!important}}</style></head><body style="margin:0;padding:24px;background:#f7f7f7;color:#202020;font-family:Arial,sans-serif;line-height:1.55"><table role="presentation" class="email-container" width="100%" cellpadding="0" cellspacing="0" style="max-width:760px;margin:0 auto;border-collapse:collapse"><tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:16px"><tr><td style="padding:24px;border-radius:16px;background:#fff5f7;border:1px solid #f1dce1"><h1 style="margin:0;font-size:24px;line-height:1.3">Payment Received</h1></td></tr></table><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr><td class="email-column" width="50%" valign="top" style="width:50%;padding:0 8px 16px 0"><table role="presentation" class="email-card" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #f1dce1;border-radius:14px;background:#fff;padding:20px"><tr><td><h2 style="margin:0 0 12px;font-size:16px">Order and payment</h2><table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px">${paymentRows}</table></td></tr></table></td><td class="email-column" width="50%" valign="top" style="width:50%;padding:0 0 16px 8px"><table role="presentation" class="email-card" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #f1dce1;border-radius:14px;background:#fff;padding:20px"><tr><td><h2 style="margin:0 0 12px;font-size:16px">Customer and delivery</h2><table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px">${customerRows}</table></td></tr></table></td></tr></table><h2 style="margin:8px 0 12px;font-size:16px">Order details</h2><table class="details-table" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;table-layout:fixed;font-size:13px"><thead><tr style="background:#fff5f7;text-align:left"><th style="padding:12px 8px">Product</th><th style="padding:12px 8px;text-align:center">Package / quantity</th><th style="padding:12px 8px;text-align:right">Rate / box</th><th style="padding:12px 8px;text-align:right">Amount</th></tr></thead><tbody>${itemRows}</tbody></table><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:16px 0 0 auto;max-width:360px"><tr><td style="padding:6px">Subtotal</td><td style="padding:6px;text-align:right"><strong>${formatCurrency(order.subtotal)}</strong></td></tr>${order.discount ? `<tr><td style="padding:6px">Total discount</td><td style="padding:6px;text-align:right"><strong>−${formatCurrency(order.discount)}</strong></td></tr>` : ""}${order.referralCodeUsed ? `<tr><td style="padding:6px">Referral code used</td><td style="padding:6px;text-align:right"><strong>${escapeHtml(order.referralCodeUsed)}</strong></td></tr>` : ""}${order.referralDiscount ? `<tr><td style="padding:6px">Referral code discount</td><td style="padding:6px;text-align:right"><strong>−${formatCurrency(order.referralDiscount)}</strong></td></tr>` : ""}${order.pointsRedeemed ? `<tr><td style="padding:6px">Wallet points redeemed</td><td style="padding:6px;text-align:right"><strong>−${formatCurrency(order.pointsRedeemed)}</strong></td></tr>` : ""}${deliveryCharges > 0 ? `<tr><td style="padding:6px">Courier charges</td><td style="padding:6px;text-align:right"><strong>${formatCurrency(deliveryCharges)}</strong></td></tr>` : ""}<tr style="color:#e94f70;font-size:18px"><td style="padding:12px 6px;border-top:1px solid #ef5f7d"><strong>Total amount</strong></td><td style="padding:12px 6px;border-top:1px solid #ef5f7d;text-align:right"><strong>${formatCurrency(order.total)}</strong></td></tr></table></td></tr></table></body></html>`,
  });
};
