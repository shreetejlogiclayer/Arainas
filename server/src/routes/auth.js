import express from "express";
import {
  rateLimit,
  sessionAuthMiddleware,
} from "../middleware/auth.js";
import * as authService from "../services/authService.js";
import {
  deleteProfilePhoto,
  getProfilePhoto,
  saveProfilePhoto,
} from "../services/profileMediaService.js";

const router = express.Router();

const saveSession = (req) =>
  new Promise((resolve, reject) => {
    req.session.save((error) => {
      if (error) {
        console.error("Failed to save authentication session:", error);
        const sessionError = new Error(
          "Unable to start your session. Please try again.",
        );
        sessionError.status = 500;
        reject(sessionError);
        return;
      }
      resolve();
    });
  });

const sendRouteError = (res, error, fallback, defaultStatus = 400) => {
  const candidateStatus = Number.isInteger(error?.status)
    ? error.status
    : error?.code
      ? 500
      : defaultStatus;
  const status =
    Number.isInteger(candidateStatus) && candidateStatus >= 400 && candidateStatus <= 599
      ? candidateStatus
      : 500;
  const message =
    status >= 500 || error?.name === "TypeError"
      ? fallback
      : error?.message || fallback;
  return res.status(status).json({ error: { status, message } });
};

const sendOtpRequestError = (res, error, fallback) => {
  const details = {
    FAST2SMS_NOT_CONFIGURED: {
      status: 503,
      message: "OTP SMS is not configured on the server.",
    },
    FAST2SMS_REJECTED: {
      status: 502,
      message:
        "Fast2SMS rejected the request. Check the authorization, sender ID, and approved DLT template settings.",
    },
    FAST2SMS_UNREACHABLE: {
      status: 502,
      message: "Fast2SMS could not be reached. Please try again shortly.",
    },
  };
  const detail =
    error?.code === "P2021" || error?.code === "P2022"
      ? {
          code: "OTP_STORAGE_NOT_READY",
          status: 503,
          message:
            "OTP storage is not initialized. Apply the pending Prisma migrations, then restart the server.",
        }
      : error?.code === "P1001" || error?.code === "P1002"
        ? {
            code: "OTP_STORAGE_UNAVAILABLE",
            status: 503,
            message: "OTP storage is unavailable. Please try again shortly.",
          }
        : details[error?.code];

  if (
    error?.status >= 500 ||
    detail ||
    (error?.code && !error?.status)
  ) {
    console.error("OTP request failed:", {
      code: detail?.code || error?.code || error?.name,
      status: detail?.status || error?.status || 500,
      providerStatus: error?.providerStatus,
    });
  }

  if (detail) {
    return res.status(detail.status).json({
      error: {
        status: detail.status,
        code: detail.code || error.code,
        message: detail.message,
      },
    });
  }
  return sendRouteError(res, error, fallback);
};

router.post(
  "/register/request-otp",
  rateLimit(10, 15 * 60 * 1000),
  async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const data = await authService.requestRegistrationOtp(req.body?.mobile);
      res.json({ success: true, message: "OTP sent successfully", data });
    } catch (error) {
      sendOtpRequestError(
        res,
        error,
        "We couldn’t send your OTP. Please try again.",
      );
    }
  },
);

router.post(
  "/register/verify-otp",
  rateLimit(30, 15 * 60 * 1000),
  async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const { mobile, otp, referredByCode } = req.body || {};
      const user = await authService.verifyRegistrationOtp(
        mobile,
        otp,
        referredByCode,
      );

      req.session.userId = user.userId;
      req.session.userMobile = user.mobile;
      await saveSession(req);

      res.status(201).json({
        success: true,
        message: "Account created successfully",
        data: { userId: user.userId, mobile: user.mobile },
      });
    } catch (error) {
      sendRouteError(
        res,
        error,
        "We couldn’t create your account. Please verify your OTP and try again.",
        500,
      );
    }
  },
);

router.post(
  "/order/request-otp",
  rateLimit(10, 15 * 60 * 1000),
  async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const data = await authService.requestOrderOtp(req.body?.mobile);
      res.json({ success: true, message: "OTP sent successfully", data });
    } catch (error) {
      sendOtpRequestError(
        res,
        error,
        "We couldn’t send your OTP. Please try again.",
      );
    }
  },
);

router.post(
  "/order/verify-otp",
  rateLimit(30, 15 * 60 * 1000),
  async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const { mobile, otp } = req.body || {};
      const user = await authService.verifyOrderOtp(mobile, otp);

      req.session.userId = user.userId;
      req.session.userMobile = user.mobile;
      await saveSession(req);

      res.json({
        success: true,
        message: "Mobile verified",
        data: {
          userId: user.userId,
          mobile: user.mobile,
          isNewUser: user.isNewUser,
        },
      });
    } catch (error) {
      sendRouteError(
        res,
        error,
        "We couldn’t verify your OTP. Please try again.",
        500,
      );
    }
  },
);

router.post(
  "/login/request-otp",
  rateLimit(10, 15 * 60 * 1000),
  async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const data = await authService.requestLoginOtp(req.body?.mobile);
      res.json({ success: true, message: "OTP sent successfully", data });
    } catch (error) {
      sendOtpRequestError(
        res,
        error,
        "We couldn’t send your OTP. Please try again.",
      );
    }
  },
);

router.post(
  "/login/verify-otp",
  rateLimit(30, 15 * 60 * 1000),
  async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const { mobile, otp, rememberMe } = req.body || {};
      const user = await authService.verifyLoginOtp(mobile, otp);

      req.session.userId = user.userId;
      req.session.userMobile = user.mobile;

      if (rememberMe === true) {
        req.session.cookie.maxAge = 30 * 24 * 60 * 60 * 1000; // 30 days
      }
      await saveSession(req);

      res.json({
        success: true,
        message: "Login successful",
        data: {
          userId: user.userId,
          mobile: user.mobile,
          profile: user.profile,
        },
      });
    } catch (error) {
      sendRouteError(
        res,
        error,
        "We couldn’t verify your OTP. Please try again.",
        500,
      );
    }
  },
);

/**
 * POST /api/auth/logout
 * Logout user
 */
router.post("/logout", sessionAuthMiddleware, (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({
        error: {
          status: 500,
          message: "Error logging out",
        },
      });
    }

    res.json({
      success: true,
      message: "Logged out successfully",
    });
  });
});

/**
 * POST /api/auth/forgot-password
 * Request password reset
 */
router.post("/forgot-password", async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({
        error: {
          status: 400,
          message: "Email is required",
        },
      });
    }

    const result = await authService.initiatePasswordReset(email);

    // Note: In production, send email with reset link
    // For now, return token for development
    res.json({
      success: true,
      message: "Password reset email sent",
      data: {
        email: result.email,
        // Token should NOT be returned in production
        // Only included here for development testing
        ...(process.env.NODE_ENV === "development" && {
          resetToken: result.token,
        }),
      },
    });
  } catch (error) {
    sendRouteError(
      res,
      error,
      "We couldn’t start a password reset right now. Please try again.",
    );
  }
});

/**
 * POST /api/auth/reset-password
 * Reset password with token
 */
router.post("/reset-password", async (req, res) => {
  try {
    const { token, newPassword, confirmPassword } = req.body;

    if (!token || !newPassword || !confirmPassword) {
      return res.status(400).json({
        error: {
          status: 400,
          message: "Missing required fields",
        },
      });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({
        error: {
          status: 400,
          message: "Passwords do not match",
        },
      });
    }

    const result = await authService.resetPassword(token, newPassword);

    res.json({
      success: true,
      message: result.message,
    });
  } catch (error) {
    sendRouteError(
      res,
      error,
      "We couldn’t reset your password. Check the link and try again.",
    );
  }
});

/**
 * GET /api/auth/me
 * Get current authenticated user
 */
router.get("/me", sessionAuthMiddleware, async (req, res) => {
  try {
    const user = await authService.getUserById(req.userId);

    res.json({
      success: true,
      data: user,
    });
  } catch (error) {
    sendRouteError(res, error, "We couldn’t load your account details.", 404);
  }
});

/**
 * PUT /api/auth/profile
 * Update user profile
 */
router.put("/profile", sessionAuthMiddleware, async (req, res) => {
  try {
    const { fullName, alternateMobile, referredByCode, address } = req.body;

    const profile = await authService.updateUserProfile(req.userId, {
      fullName,
      alternateMobile,
      referredByCode,
      address,
    });

    res.json({
      success: true,
      message: "Profile updated",
      data: profile,
    });
  } catch (error) {
    sendRouteError(res, error, "We couldn’t update your profile. Please try again.");
  }
});

router.post("/addresses", sessionAuthMiddleware, async (req, res) => {
  try {
    const address = await authService.createUserAddress(
      req.userId,
      req.body.address,
    );
    res.status(201).json({ success: true, data: address });
  } catch (error) {
    sendRouteError(res, error, "We couldn’t save this address. Please try again.");
  }
});

router.put("/addresses/:addressId", sessionAuthMiddleware, async (req, res) => {
  try {
    const address = await authService.updateUserAddress(
      req.userId,
      req.params.addressId,
      req.body.address,
    );
    res.json({ success: true, data: address });
  } catch (error) {
    sendRouteError(res, error, "We couldn’t update this address. Please try again.");
  }
});

router.patch(
  "/addresses/:addressId/default",
  sessionAuthMiddleware,
  async (req, res) => {
    try {
      const address = await authService.setDefaultUserAddress(
        req.userId,
        req.params.addressId,
      );
      res.json({ success: true, data: address });
    } catch (error) {
      sendRouteError(
        res,
        error,
        "We couldn’t update your default address. Please try again.",
      );
    }
  },
);

router.delete(
  "/addresses/:addressId",
  sessionAuthMiddleware,
  async (req, res) => {
    try {
      await authService.deleteUserAddress(req.userId, req.params.addressId);
      res.json({ success: true, message: "Address deleted" });
    } catch (error) {
      sendRouteError(res, error, "We couldn’t delete this address. Please try again.");
    }
  },
);

router.post(
  "/profile/photo",
  sessionAuthMiddleware,
  express.raw({
    type: ["image/jpeg", "image/png", "image/webp"],
    limit: "3mb",
  }),
  async (req, res) => {
    try {
      const photo = await saveProfilePhoto(
        req.userId,
        req.headers["content-type"]?.split(";")[0],
        req.body,
      );
      res.status(201).json({ success: true, data: photo });
    } catch (error) {
      sendRouteError(res, error, "We couldn’t update your profile photo. Please try again.");
    }
  },
);

router.get(
  "/profile/photos/:photoId",
  sessionAuthMiddleware,
  async (req, res, next) => {
    try {
      const photo = await getProfilePhoto(req.userId, req.params.photoId);
      if (!photo) {
        return res.status(404).json({
          error: { status: 404, message: "Profile photo not found" },
        });
      }
      res.set({
        "Cache-Control": "private, max-age=3600",
        "Content-Type": photo.contentType,
        "X-Content-Type-Options": "nosniff",
      });
      return res.sendFile(photo.path, (error) => {
        if (error && !res.headersSent) next(error);
      });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/profile/photos/:photoId",
  sessionAuthMiddleware,
  async (req, res) => {
    try {
      await deleteProfilePhoto(req.userId, req.params.photoId);
      res.json({ success: true, message: "Profile photo deleted" });
    } catch (error) {
      sendRouteError(res, error, "We couldn’t remove your profile photo. Please try again.");
    }
  },
);

router.post(
  "/aadhaar/request-otp",
  sessionAuthMiddleware,
  async (req, res) => {
    try {
      const data = await authService.requestAadhaarOtp(
        req.userId,
        req.body.aadhaar,
      );
      res.json({ success: true, data });
    } catch (error) {
      const status = error?.message?.includes("unavailable") ? 503 : undefined;
      sendRouteError(
        res,
        error,
        "We couldn’t request verification right now. Please try again later.",
        status || 400,
      );
    }
  },
);

router.post(
  "/aadhaar/verify-otp",
  sessionAuthMiddleware,
  async (req, res) => {
    try {
      const data = await authService.verifyAadhaarOtp(
        req.userId,
        req.body.otp,
      );
      res.json({ success: true, data });
    } catch (error) {
      const status = error?.message?.includes("unavailable") ? 503 : undefined;
      sendRouteError(
        res,
        error,
        "We couldn’t verify your details right now. Please try again later.",
        status || 400,
      );
    }
  },
);

/**
 * GET /api/auth/referrals
 * Get user's referral information
 */
router.get("/referrals", sessionAuthMiddleware, async (req, res) => {
  try {
    const referralInfo = await authService.getUserReferralInfo(req.userId);

    res.json({
      success: true,
      data: referralInfo,
    });
  } catch (error) {
    sendRouteError(res, error, "We couldn’t load your referral information. Please try again.", 500);
  }
});

export default router;
