import React from "react";
import { ArrowRight, ShoppingBag } from "lucide-react";
import { Link } from "react-router-dom";
import AuthCard from "../../components/AuthCard/AuthCard";

const AuthOptionsPage = () => {
  return (
    <AuthCard
      title="Order with Araina"
      subtitle="Verify your mobile number to place an order"
      className="max-w-lg"
    >
      <div>
        <Link
          to="/portal/order-now"
          className="araina-heartbeat group flex w-full items-center gap-4 rounded-lg border border-araina-pink/20 p-5 transition-all hover:border-araina-pink hover:bg-araina-pink/5"
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-araina-pink/10 text-araina-pink">
            <ShoppingBag size={22} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-araina-black">
              Order Now
            </span>
            <span className="mt-1 block text-xs leading-relaxed text-araina-black/60">
              Continue with a one-time password sent to your mobile.
            </span>
          </span>
          <ArrowRight
            size={18}
            className="shrink-0 text-araina-pink transition-transform group-hover:translate-x-1"
          />
        </Link>
      </div>
    </AuthCard>
  );
};

export default AuthOptionsPage;
