import React, { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import AuthCard from "../../components/AuthCard/AuthCard";
import { isValidIndianPhone } from "../../utils/formatters";
import { getPortalErrorMessage } from "../../utils/errorMessages";
import { requestPortalJson } from "../../utils/portalApi";

const LoginPage = ({ onAuthenticated }) => {
  const navigate = useNavigate();
  const [mobile, setMobile] = useState("");
  const [otp, setOtp] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [otpRequested, setOtpRequested] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [errors, setErrors] = useState({});
  const [apiError, setApiError] = useState("");

  useEffect(() => {
    if (resendSeconds <= 0) return undefined;
    const timer = window.setTimeout(
      () => setResendSeconds((seconds) => Math.max(0, seconds - 1)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  const validateMobile = () => {
    const newErrors = {};
    if (!mobile.trim()) {
      newErrors.mobile = "Mobile number is required";
    } else if (!isValidIndianPhone(mobile)) {
      newErrors.mobile = "Please enter a valid 10-digit Indian mobile number";
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSendOtp = async (e) => {
    e?.preventDefault();
    setApiError("");
    if (!validateMobile()) return;

    setIsLoading(true);
    try {
      const result = await requestPortalJson("/api/auth/login/request-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobile }),
      });
      setOtpRequested(true);
      setOtp("");
      setResendSeconds(result.resendAfterSeconds || 60);
    } catch (err) {
      setApiError(
        err?.status >= 400 && err.status < 500
          ? err.message
          : getPortalErrorMessage(err, "We couldn’t send your OTP. Please try again."),
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setApiError("");
    const newErrors = {};
    if (!/^\d{6}$/.test(otp)) {
      newErrors.otp = "Enter the 6-digit OTP sent to your mobile number";
    }
    setErrors(newErrors);
    if (Object.keys(newErrors).length > 0) return;

    setIsLoading(true);
    try {
      const user = await requestPortalJson("/api/auth/login/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobile, otp, rememberMe }),
      });

      localStorage.setItem("authToken", "session");
      localStorage.setItem("userMobile", user.mobile || mobile);
      localStorage.removeItem("userEmail");
      onAuthenticated?.();
      navigate(
        user.profile?.fullName?.trim() && user.profile?.address?.id
          ? "/portal/dashboard"
          : "/portal/create-profile",
      );
    } catch (err) {
      setApiError(
        err?.status >= 400 && err.status < 500
          ? err.message
          : getPortalErrorMessage(err, "We couldn’t verify your OTP. Please try again."),
      );
    } finally {
      setIsLoading(false);
    }
  };

  const changeMobile = () => {
    setOtpRequested(false);
    setOtp("");
    setResendSeconds(0);
    setApiError("");
    setErrors({});
  };

  return (
    <AuthCard
      title="Welcome"
      subtitle="Sign in to your Araina account to continue"
      isLoading={isLoading}
    >
      <form
        onSubmit={otpRequested ? handleVerifyOtp : handleSendOtp}
        className="space-y-6"
      >
        {apiError && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-4">
            <p className="text-sm text-red-700">{apiError}</p>
          </div>
        )}

        <div>
          <label className="block text-xs uppercase font-semibold text-araina-black mb-2 tracking-widest">
            Mobile Number <span className="text-araina-pink">*</span>
          </label>
          <input
            type="tel"
            value={mobile}
            autoComplete="tel"
            onChange={(e) => {
              setMobile(e.target.value);
              if (errors.mobile) setErrors({ ...errors, mobile: "" });
            }}
            placeholder="10-digit number"
            className={`w-full px-4 py-3 border rounded-lg focus:outline-none focus:ring-2 focus:ring-araina-pink/50 transition-all text-sm ${
              errors.mobile
                ? "border-red-300 bg-red-50"
                : "border-araina-pink/20 bg-araina-white"
            }`}
            disabled={otpRequested || isLoading}
          />
          {errors.mobile && (
            <p className="text-xs text-red-600 mt-1">{errors.mobile}</p>
          )}
          {otpRequested && (
            <button
              type="button"
              onClick={changeMobile}
              className="text-xs text-araina-pink hover:text-araina-pink/80 mt-2"
              disabled={isLoading}
            >
              Change mobile number
            </button>
          )}
        </div>

        {otpRequested && (
          <div>
            <label className="block text-xs uppercase font-semibold text-araina-black mb-2 tracking-widest">
              6-Digit OTP <span className="text-araina-pink">*</span>
            </label>
            <p className="text-xs text-araina-black/60 mb-2">
              Your OTP is valid for 5 minutes.
            </p>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={otp}
              onChange={(e) => {
                setOtp(e.target.value.replace(/\D/g, "").slice(0, 6));
                if (errors.otp) setErrors({ ...errors, otp: "" });
              }}
              placeholder="Enter OTP"
              className={`w-full px-4 py-3 border rounded-lg focus:outline-none focus:ring-2 focus:ring-araina-pink/50 transition-all text-sm ${
                errors.otp
                  ? "border-red-300 bg-red-50"
                  : "border-araina-pink/20 bg-araina-white"
              }`}
              disabled={isLoading}
            />
            {errors.otp && (
              <p className="text-xs text-red-600 mt-1">{errors.otp}</p>
            )}
            <button
              type="button"
              onClick={handleSendOtp}
              disabled={isLoading || resendSeconds > 0}
              className="text-xs text-araina-pink hover:text-araina-pink/80 disabled:text-araina-black/40 mt-2"
            >
              {resendSeconds > 0
                ? `Resend OTP in ${Math.floor(resendSeconds / 60)}:${String(resendSeconds % 60).padStart(2, "0")}`
                : "Resend OTP"}
            </button>
          </div>
        )}

        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={rememberMe}
            onChange={(e) => setRememberMe(e.target.checked)}
            disabled={isLoading}
            className="w-4 h-4 rounded border-araina-pink/30 text-araina-pink focus:ring-2 focus:ring-araina-pink/50"
          />
          <span className="text-xs text-araina-black/70">Remember me</span>
        </label>

        <button
          type="submit"
          disabled={isLoading || (otpRequested && otp.length !== 6)}
          className="w-full bg-araina-pink hover:bg-araina-pink/90 disabled:bg-araina-pink/50 text-araina-white uppercase text-xs font-semibold tracking-widest py-3 rounded-lg transition-all duration-300 shadow-md hover:shadow-lg shadow-araina-pink/20"
        >
          {isLoading
            ? otpRequested
              ? "Verifying..."
              : "Sending OTP..."
            : otpRequested
              ? "Verify & Sign In"
              : "Send OTP"}
        </button>

        <div className="flex justify-center">
          <Link
            to="/portal/forgot-password"
            className="text-xs text-araina-pink hover:text-araina-pink/80 transition-colors font-medium"
          >
            Forgot Password?
          </Link>
        </div>

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-araina-pink/10" />
          </div>
          <div className="relative flex justify-center text-xs">
            <span className="px-2 bg-araina-white text-araina-black/50">OR</span>
          </div>
        </div>

        <p className="text-center text-sm text-araina-black/70">
          Don't have an account?{" "}
          <Link
            to="/portal/register"
            className="text-araina-pink hover:text-araina-pink/80 font-semibold transition-colors"
          >
            Create Account
          </Link>
        </p>
      </form>
    </AuthCard>
  );
};

export default LoginPage;
