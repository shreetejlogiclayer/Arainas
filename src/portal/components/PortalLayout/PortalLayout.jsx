import React, { useState } from "react";
import { LogOut, Menu, X } from "lucide-react";
import { useNavigate, useLocation } from "react-router-dom";

/**
 * Portal Layout Component
 * Provides consistent header, navigation, and layout for all portal pages
 * Uses Araina design system (colors, fonts, animations)
 */
const PortalLayout = ({
  children,
  showHeader = true,
  showSidebar = false,
  isAuthenticated = false,
}) => {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const currentYear = new Date().getFullYear();

  const handleLogout = () => {
    // TODO: Implement logout API call
    localStorage.removeItem("authToken");
    localStorage.removeItem("userMobile");
    localStorage.removeItem("userEmail");
    navigate("/portal/login");
  };

  return (
    <div className="portal-theme butterfly-background relative isolate min-h-screen overflow-hidden bg-gradient-to-tr from-araina-white via-araina-pink/5 to-araina-blue/5 text-araina-black font-unbounded">
      {/* ==================== HEADER ==================== */}
      {showHeader && (
        <header className="fixed top-0 left-0 right-0 z-40 border-b border-araina-pink/10 bg-araina-white/90 backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
            {/* Logo */}
            <div
              onClick={() =>
                navigate(isAuthenticated ? "/portal/dashboard" : "/")
              }
              className="cursor-pointer flex items-center"
            >
              <img
                src="/assets/logo/araina-logo-dark.png"
                alt="ARAINA"
                className="h-12 sm:h-14 w-auto object-contain"
              />
            </div>

            {/* Desktop Navigation */}
            {isAuthenticated && (
              <nav className="hidden lg:flex items-center gap-8">
                <button
                  onClick={() => navigate("/portal/dashboard")}
                  className={`text-xs uppercase tracking-widest font-medium transition-colors ${
                    location.pathname === "/portal/dashboard"
                      ? "text-araina-pink"
                      : "text-araina-black/70 hover:text-araina-pink"
                  }`}
                >
                  Dashboard
                </button>
                <button
                  onClick={() => navigate("/portal/orders")}
                  className={`text-xs uppercase tracking-widest font-medium transition-colors ${
                    location.pathname.includes("/portal/order")
                      ? "text-araina-pink"
                      : "text-araina-black/70 hover:text-araina-pink"
                  }`}
                >
                  Orders
                </button>
                <button
                  onClick={() => navigate("/portal/profile")}
                  className={`text-xs uppercase tracking-widest font-medium transition-colors ${
                    location.pathname === "/portal/profile"
                      ? "text-araina-pink"
                      : "text-araina-black/70 hover:text-araina-pink"
                  }`}
                >
                  Profile
                </button>
              </nav>
            )}

            {/* Right Actions */}
            <div className="flex items-center gap-4">
              {isAuthenticated && (
                <button
                  onClick={handleLogout}
                  className="hidden lg:flex items-center gap-2 text-xs uppercase tracking-widest font-medium text-araina-black/70 hover:text-araina-pink transition-colors"
                >
                  <LogOut size={16} />
                  Logout
                </button>
              )}

              {/* Mobile Menu Toggle */}
              <button
                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                className="lg:hidden p-2 text-araina-black hover:text-araina-pink transition-colors"
              >
                {isMobileMenuOpen ? <X size={24} /> : <Menu size={24} />}
              </button>
            </div>
          </div>

          {/* Mobile Menu */}
          {isMobileMenuOpen && isAuthenticated && (
            <div className="lg:hidden border-t border-araina-pink/10 bg-araina-white">
              <nav className="flex flex-col gap-4 px-6 py-4">
                <button
                  onClick={() => {
                    navigate("/portal/dashboard");
                    setIsMobileMenuOpen(false);
                  }}
                  className="text-sm uppercase tracking-widest font-medium text-araina-black hover:text-araina-pink transition-colors text-left"
                >
                  Dashboard
                </button>
                <button
                  onClick={() => {
                    navigate("/portal/orders");
                    setIsMobileMenuOpen(false);
                  }}
                  className="text-sm uppercase tracking-widest font-medium text-araina-black hover:text-araina-pink transition-colors text-left"
                >
                  Orders
                </button>
                <button
                  onClick={() => {
                    navigate("/portal/profile");
                    setIsMobileMenuOpen(false);
                  }}
                  className="text-sm uppercase tracking-widest font-medium text-araina-black hover:text-araina-pink transition-colors text-left"
                >
                  Profile
                </button>
                <hr className="border-araina-pink/10 my-2" />
                <button
                  onClick={() => {
                    handleLogout();
                    setIsMobileMenuOpen(false);
                  }}
                  className="text-sm uppercase tracking-widest font-medium text-araina-black hover:text-araina-pink transition-colors text-left flex items-center gap-2"
                >
                  <LogOut size={16} />
                  Logout
                </button>
              </nav>
            </div>
          )}
        </header>
      )}

      {/* ==================== MAIN CONTENT ==================== */}
      <main
        className={`relative z-10 min-w-0 w-full ${showHeader ? "pt-24 sm:pt-28" : ""} min-h-screen bg-transparent`}
      >
        <div className="mx-auto w-full max-w-7xl min-w-0 px-4 py-8 sm:px-6 sm:py-12">{children}</div>
      </main>

      {/* ==================== FOOTER ==================== */}
      <footer className="relative z-10 mt-16 border-t border-araina-pink/10 bg-araina-white/85 py-8 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6">
          <div className="flex flex-col items-center justify-between text-center text-[11px] font-light text-araina-black/50 sm:flex-row sm:text-left">
            <p className="text-sm">
              © {currentYear} Royo Essentials LLP. All rights reserved. | ARAINA
            </p>
            <p className="mt-3 text-sm sm:mt-0">
              Designed &amp; Developed by{" "}
              <span className="font-semibold">Logic Layer</span>
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default PortalLayout;
