import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import AuthCard from "../../components/AuthCard/AuthCard";
import { isValidIndianPhone } from "../../utils/formatters";
import { getPortalErrorMessage } from "../../utils/errorMessages";
import { requestPortalJson } from "../../utils/portalApi";

const OrderNowPage = ({ onAuthenticated }) => {
  const navigate = useNavigate();
  const [mobile, setMobile] = useState("");
  const [otp, setOtp] = useState("");
  const [otpRequested, setOtpRequested] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [fieldError, setFieldError] = useState("");

  useEffect(() => {
    if (resendSeconds <= 0) return undefined;
    const timer = window.setTimeout(
      () => setResendSeconds((seconds) => Math.max(0, seconds - 1)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  const requestOtp = async (event) => {
    event?.preventDefault();
    setError("");
    setFieldError("");
    if (!isValidIndianPhone(mobile)) {
      setFieldError(
        mobile.trim()
          ? "Please enter a valid 10-digit Indian mobile number."
          : "Mobile number is required.",
      );
      return;
    }

    setIsLoading(true);
    try {
      const result = await requestPortalJson("/api/auth/order/request-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobile }),
      });
      setOtpRequested(true);
      setOtp("");
      setResendSeconds(result.resendAfterSeconds || 60);
    } catch (requestError) {
      setError(
        requestError?.status >= 400 && requestError.status < 500
          ? requestError.message
          : getPortalErrorMessage(
              requestError,
              "We couldn’t send your OTP. Please try again.",
            ),
      );
    } finally {
      setIsLoading(false);
    }
  };

  const verifyOtp = async (event) => {
    event.preventDefault();
    setError("");
    if (!/^\d{6}$/.test(otp)) {
      setFieldError("Enter the 6-digit OTP sent to your mobile number.");
      return;
    }
    setFieldError("");
    setIsLoading(true);
    try {
      const user = await requestPortalJson("/api/auth/order/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobile, otp }),
      });
      localStorage.setItem("authToken", "session");
      localStorage.setItem("userMobile", user.mobile || mobile);
      localStorage.removeItem("userEmail");
      onAuthenticated?.();
      navigate(
        user.isNewUser
          ? "/portal/create-profile"
          : "/portal/orders",
        user.isNewUser ? { state: { returnToOrders: true } } : undefined,
      );
    } catch (verifyError) {
      setError(
        verifyError?.status >= 400 && verifyError.status < 500
          ? verifyError.message
          : getPortalErrorMessage(
              verifyError,
              "We couldn’t verify your OTP. Please try again.",
            ),
      );
    } finally {
      setIsLoading(false);
    }
  };

  const changeMobile = () => {
    setOtpRequested(false);
    setOtp("");
    setResendSeconds(0);
    setError("");
    setFieldError("");
  };

  return (
    <AuthCard
      title="Order Now"
      subtitle="Verify your mobile number to continue"
      isLoading={isLoading}
    >
      <form
        onSubmit={otpRequested ? verifyOtp : requestOtp}
        className="space-y-5"
      >
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-4">
            <p className="text-sm text-red-700">{error}</p>
          </div>
        )}

        <div>
          <label className="mb-2 block text-xs font-semibold uppercase tracking-widest text-araina-black">
            Mobile Number <span className="text-araina-pink">*</span>
          </label>
          <input
            type="tel"
            autoComplete="tel"
            value={mobile}
            onChange={(event) => {
              setMobile(event.target.value);
              setFieldError("");
            }}
            placeholder="10-digit number"
            disabled={otpRequested || isLoading}
            className={`w-full rounded-lg border bg-araina-white px-4 py-3 text-sm transition-all focus:outline-none focus:ring-2 focus:ring-araina-pink/50 ${
              fieldError
                ? "border-red-300 bg-red-50"
                : "border-araina-pink/20"
            }`}
          />
          {fieldError && !otpRequested && (
            <p className="mt-1 text-xs text-red-600">{fieldError}</p>
          )}
          {otpRequested && (
            <button
              type="button"
              onClick={changeMobile}
              disabled={isLoading}
              className="mt-2 text-xs font-medium text-araina-pink hover:text-araina-pink/80"
            >
              Change mobile number
            </button>
          )}
        </div>

        {otpRequested && (
          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-widest text-araina-black">
              6-Digit OTP <span className="text-araina-pink">*</span>
            </label>
            <p className="mb-2 text-xs text-araina-black/60">
              Enter the OTP sent to your mobile. It is valid for 5 minutes.
            </p>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={otp}
              onChange={(event) => {
                setOtp(event.target.value.replace(/\D/g, "").slice(0, 6));
                setFieldError("");
              }}
              placeholder="Enter OTP"
              disabled={isLoading}
              className={`w-full rounded-lg border bg-araina-white px-4 py-3 text-sm transition-all focus:outline-none focus:ring-2 focus:ring-araina-pink/50 ${
                fieldError
                  ? "border-red-300 bg-red-50"
                  : "border-araina-pink/20"
              }`}
            />
            {fieldError && otpRequested && (
              <p className="mt-1 text-xs text-red-600">{fieldError}</p>
            )}
            <button
              type="button"
              onClick={requestOtp}
              disabled={isLoading || resendSeconds > 0}
              className="mt-2 text-xs font-medium text-araina-pink hover:text-araina-pink/80 disabled:text-araina-black/40"
            >
              {resendSeconds > 0
                ? `Resend OTP in ${Math.floor(resendSeconds / 60)}:${String(resendSeconds % 60).padStart(2, "0")}`
                : "Resend OTP"}
            </button>
          </div>
        )}

        <button
          type="submit"
          disabled={isLoading || (otpRequested && otp.length !== 6)}
          className="w-full rounded-lg bg-araina-pink py-3 text-xs font-semibold uppercase tracking-widest text-araina-white shadow-md shadow-araina-pink/20 transition-all duration-300 hover:bg-araina-pink/90 hover:shadow-lg disabled:bg-araina-pink/50"
        >
          {isLoading
            ? otpRequested
              ? "Verifying..."
              : "Sending OTP..."
            : otpRequested
              ? "Verify & Continue"
              : "Send OTP"}
        </button>
      </form>
    </AuthCard>
  );
};

export default OrderNowPage;
