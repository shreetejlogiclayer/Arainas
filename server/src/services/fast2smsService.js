const FAST2SMS_URL = "https://www.fast2sms.com/dev/bulkV2";

const fast2SmsError = (message, status, code, providerStatus) => {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  if (Number.isInteger(providerStatus)) {
    error.providerStatus = providerStatus;
  }
  return error;
};

export const sendFast2SmsOtp = async (mobile, otp) => {
  const authorization = process.env.FAST2SMS_API_KEY;
  const messageId = process.env.FAST2SMS_MESSAGE_ID;
  if (!authorization || !messageId) {
    throw fast2SmsError(
      "Fast2SMS is not configured.",
      503,
      "FAST2SMS_NOT_CONFIGURED",
    );
  }

  const body = new URLSearchParams({
    route: "dlt",
    sender_id: process.env.FAST2SMS_SENDER_ID || "ROYO",
    message: messageId,
    variables_values: otp,
    flash: "0",
    numbers: mobile,
  });

  let response;
  try {
    response = await fetch(FAST2SMS_URL, {
      method: "POST",
      headers: {
        authorization,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw fast2SmsError(
      "Fast2SMS could not be reached.",
      502,
      "FAST2SMS_UNREACHABLE",
    );
  }

  let result;
  try {
    result = await response.json();
  } catch {
    result = null;
  }

  if (!response.ok || result?.return !== true) {
    throw fast2SmsError(
      "Fast2SMS rejected the OTP request.",
      502,
      "FAST2SMS_REJECTED",
      result?.status_code,
    );
  }
};
