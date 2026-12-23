import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Copy } from "lucide-react";
import PortalLayout from "../../components/PortalLayout/PortalLayout";
import { formatPhone } from "../../utils/formatters";
import { getPortalErrorMessage } from "../../utils/errorMessages";
import { requestPortalJson } from "../../utils/portalApi";

/**
 * Dashboard Page
 * Main hub for authenticated users
 * Shows welcome message, profile status, summary cards
 */
const DashboardPage = () => {
  const navigate = useNavigate();
  const [userData, setUserData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [referralCodeCopied, setReferralCodeCopied] = useState(false);
  const [copyError, setCopyError] = useState("");

  const copyReferralCode = async () => {
    if (!userData?.referralCode) return;
    try {
      await navigator.clipboard.writeText(userData.referralCode);
      setCopyError("");
      setReferralCodeCopied(true);
      window.setTimeout(() => setReferralCodeCopied(false), 2000);
    } catch {
      setCopyError("Could not access clipboard. Select and copy your referral code.");
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    const loadUser = async () => {
      try {
        const [accountResult, ordersResult, referralsResult] = await Promise.allSettled([
          requestPortalJson("/api/auth/me", { signal: controller.signal }),
          requestPortalJson("/api/orders", { signal: controller.signal }),
          requestPortalJson("/api/auth/referrals", { signal: controller.signal }),
        ]);
        if (accountResult.status === "rejected") throw accountResult.reason;
        const user = accountResult.value;
        if (!user || typeof user !== "object") {
          throw new Error("We couldn’t load your account. Please refresh and try again.");
        }
        setUserData({
          name: user.profile?.fullName?.trim() || "Araina Member",
          mobile: user.mobile,
          referralCode: null,
          totalOrders: null,
          referralCount: 0,
          referralPoints: user.profile?.referralPoints || 0,
        });
        if (user.mobile) localStorage.setItem("userMobile", user.mobile);
        localStorage.removeItem("userEmail");

        const dashboardErrors = [];
        if (ordersResult.status === "fulfilled") {
          if (Array.isArray(ordersResult.value)) {
            setUserData((current) => ({
              ...current,
              totalOrders: ordersResult.value.length,
            }));
          } else {
            dashboardErrors.push("We couldn’t load your order count. Please try again.");
          }
        } else {
          dashboardErrors.push(
            getPortalErrorMessage(
              ordersResult.reason,
              "We couldn’t load your order count. Please try again.",
            ),
          );
        }
        if (
          referralsResult.status === "fulfilled" &&
          typeof referralsResult.value?.referralCode === "string"
        ) {
          setUserData((current) => ({
            ...current,
            referralCode: referralsResult.value.referralCode,
          }));
        } else {
          dashboardErrors.push(
            referralsResult.status === "rejected"
              ? getPortalErrorMessage(
                  referralsResult.reason,
                  "We couldn’t load your referral code. Please try again.",
                )
              : "We couldn’t load your referral code. Please try again.",
          );
        }
        if (dashboardErrors.length) setLoadError(dashboardErrors.join(" "));
      } catch (error) {
        if (error.name !== "AbortError") {
          setLoadError(
            getPortalErrorMessage(
              error,
              "We couldn’t load your dashboard. Please refresh and try again.",
            ),
          );
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    };

    loadUser();
    return () => controller.abort();
  }, []);

  if (isLoading) {
    return (
      <PortalLayout showHeader={true} isAuthenticated={true}>
        <div className="flex items-center justify-center py-20">
          <div className="text-center">
            <div className="w-12 h-12 rounded-full border-4 border-araina-pink/20 border-t-araina-pink animate-spin mx-auto mb-4" />
            <p className="text-araina-black/70 text-sm uppercase tracking-widest">
              Loading Dashboard...
            </p>
          </div>
        </div>
      </PortalLayout>
    );
  }

  return (
    <PortalLayout showHeader={true} isAuthenticated={true}>
      <div className="max-w-5xl">
        {/* Welcome Section */}
        <div className="mb-12">
          <h1 className="text-3xl sm:text-4xl font-bold text-araina-black mb-2 tracking-tight">
            Welcome, {userData?.name}! 👋
          </h1>
          <p className="text-araina-black/60 text-base">
            Here's your Araina Member Dashboard
          </p>
          <div className="mt-4 inline-grid max-w-full grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-h-24 w-56 max-w-full rounded-2xl border border-araina-pink/15 bg-gradient-to-br from-white via-araina-pink/[0.04] to-araina-blue/[0.08] px-4 py-3 text-left shadow-sm shadow-araina-pink/5">
              <h2 className="text-sm font-semibold text-araina-black">
                Mobile number
              </h2>
              <p className="mt-0.5 text-xs text-araina-black/55">
                Your registered number
              </p>
              <span className="mt-3 inline-flex max-w-full break-all rounded-lg border border-araina-pink/15 bg-white px-3 py-2 text-sm font-semibold tracking-wider text-araina-black">
                {userData?.mobile ? formatPhone(userData.mobile) : "Not available"}
              </span>
            </div>
            <div className="min-h-24 w-56 max-w-full rounded-2xl border border-araina-pink/15 bg-gradient-to-br from-white via-araina-pink/[0.04] to-araina-blue/[0.08] px-4 py-3 text-left shadow-sm shadow-araina-pink/5">
              <h2 className="text-sm font-semibold text-araina-black">
                Your referral code
              </h2>
              <p className="mt-0.5 text-xs text-araina-black/55">
                Share it with a friend
              </p>
              <div className="mt-3 flex min-w-0 items-center gap-2">
                <code className="flex min-w-0 flex-1 items-center break-all rounded-lg border border-araina-pink/15 bg-white px-3 py-2 text-sm font-semibold tracking-wider text-araina-pink">
                  {userData?.referralCode || "Not available"}
                </code>
                <button
                  type="button"
                  onClick={copyReferralCode}
                  disabled={!userData?.referralCode}
                  aria-label={referralCodeCopied ? "Referral code copied" : "Copy referral code"}
                  title={referralCodeCopied ? "Copied" : "Copy referral code"}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-araina-pink/15 bg-white text-araina-pink transition-colors hover:bg-araina-pink/5 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {referralCodeCopied ? <Check size={16} /> : <Copy size={16} />}
                </button>
              </div>
              {copyError && (
                <p role="alert" className="mt-2 text-[11px] text-red-600">
                  {copyError}
                </p>
              )}
            </div>
          </div>
        </div>
        {loadError && (
          <div
            role="alert"
            className="mb-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
          >
            {loadError}
          </div>
        )}

        {/* Action Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-12">
          <button
            onClick={() => navigate("/portal/orders")}
            className="bg-araina-pink hover:bg-araina-pink/90 text-araina-white uppercase text-sm font-semibold tracking-widest py-4 rounded-lg transition-all shadow-md hover:shadow-lg"
          >
            Place New Order
          </button>
          <button
            onClick={() => navigate("/portal/profile")}
            className="border-2 border-araina-pink text-araina-pink hover:bg-araina-pink hover:text-araina-white uppercase text-sm font-semibold tracking-widest py-4 rounded-lg transition-all"
          >
            View Profile
          </button>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-12">
          {/* Total Orders Card */}
          <div className="bg-araina-white border border-araina-pink/10 rounded-lg p-6">
            <p className="text-xs uppercase font-bold text-araina-black/60 tracking-widest mb-3">
              Total Orders
            </p>
            <p className="text-3xl font-bold text-araina-pink">
              {userData?.totalOrders ?? "—"}
            </p>
            <p className="text-xs text-araina-black/50 mt-2">
              {userData?.totalOrders == null
                ? "Orders unavailable"
                : userData.totalOrders === 0
                  ? "Start your first order"
                  : "Keep shopping"}
            </p>
          </div>

          {/* Referral Count Card */}
          <div className="bg-araina-white border border-araina-blue/10 rounded-lg p-6">
            <p className="text-xs uppercase font-bold text-araina-black/60 tracking-widest mb-3">
              Referrals
            </p>
            <p className="text-3xl font-bold text-araina-blue">
              {userData?.referralCount || 0}
            </p>
            <p className="text-xs text-araina-black/50 mt-2">
              Invite friends & earn wallet points
            </p>
          </div>

          {/* Available Coupons Card */}
          <div className="bg-araina-white border border-araina-pink/10 rounded-lg p-6">
            <p className="text-xs uppercase font-bold text-araina-black/60 tracking-widest mb-3">
              Wallet Points
            </p>
            <p className="text-3xl font-bold text-araina-pink">
              {userData?.referralPoints || 0}
            </p>
            <p className="text-xs text-araina-black/50 mt-2">1 point = ₹1 off</p>
          </div>

        </div>

        {/* Quick Links */}
        <div className="bg-araina-white border border-araina-pink/10 rounded-lg p-8">
          <h2 className="text-xl font-bold text-araina-black mb-6 tracking-tight">
            Quick Links
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <button
              onClick={() => navigate("/portal/orders")}
              className="text-left p-4 rounded-lg border border-araina-pink/20 hover:border-araina-pink hover:bg-araina-pink/5 transition-all"
            >
              <p className="font-semibold text-araina-black">My Orders</p>
              <p className="text-xs text-araina-black/60">View order history</p>
            </button>
            <button
              onClick={() => navigate("/portal/referrals")}
              className="text-left p-4 rounded-lg border border-araina-blue/20 hover:border-araina-blue hover:bg-araina-blue/5 transition-all"
            >
              <p className="font-semibold text-araina-black">Referrals</p>
              <p className="text-xs text-araina-black/60">Share & earn</p>
            </button>
          </div>
        </div>
      </div>
    </PortalLayout>
  );
};

export default DashboardPage;
