const FAST2SMS_URL = "https://www.fast2sms.com/dev/bulkV2";

export const sendFast2SmsOtp = async (mobile, otp) => {
  const authorization = process.env.FAST2SMS_API_KEY;
  const messageId = process.env.FAST2SMS_MESSAGE_ID;
  if (!authorization || !messageId) {
    const error = new Error("Fast2SMS is not configured.");
    error.status = 503;
    throw error;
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
    const error = new Error("Fast2SMS could not be reached.");
    error.status = 502;
    throw error;
  }

  let result;
  try {
    result = await response.json();
  } catch {
    result = null;
  }

  if (!response.ok || result?.return !== true) {
    const error = new Error("Fast2SMS rejected the OTP request.");
    error.status = 502;
    throw error;
  }
};
