import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X, Download, ShieldCheck, Zap, ArrowUpRight, ArrowRight } from "lucide-react";
import { SignInButton } from "@clerk/clerk-react";
import { loadRazorpaySdk, createPassOrder, verifyPassPayment } from "../../services/downloadGateService";

const getTimezoneCurrencyFallback = () => {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    return tz === "Asia/Kolkata" || tz === "Asia/Calcutta" ? "INR" : "USD";
  } catch {
    return "INR";
  }
};

export default function DownloadGateModal({
  isOpen,
  onClose,
  clerkUser,
  resourceType = "ats_report",
  resourceId = "default",
  resourceName = "ATS Analysis Report PDF",
  actionType = "download",
  onSuccessDownload,
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const hasManualCurrencyRef = useRef(false);
  const [currency, setCurrency] = useState(getTimezoneCurrencyFallback);
  const [detectingCurrency, setDetectingCurrency] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    let isCancelled = false;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4500);

    if (!hasManualCurrencyRef.current) {
      setDetectingCurrency(true);
    }

    const fetchCountry = async (url, pick) => {
      const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const code = String(pick(data) || "").trim().toUpperCase();
      if (!/^[A-Z]{2}$/.test(code)) throw new Error("Invalid country code");
      return code;
    };

    const detectCountryCurrency = async () => {
      let countryCode = "";
      try {
        countryCode = await Promise.any([
          fetchCountry("https://ipwho.is/", (d) => d?.country_code),
          fetchCountry("https://get.geojs.io/v1/ip/country.json", (d) => d?.country),
          fetchCountry("https://api.country.is/", (d) => d?.country),
        ]);
      } catch {
        // Keep timezone fallback if all geo lookups fail
      }

      if (!isCancelled && countryCode && !hasManualCurrencyRef.current) {
        setCurrency(countryCode === "IN" ? "INR" : "USD");
      }
      if (!isCancelled) {
        setDetectingCurrency(false);
      }
    };

    detectCountryCurrency();
    return () => {
      isCancelled = true;
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const isUSD = currency === "USD";
  const priceLabel = isUSD ? "$1" : "₹8";

  const handleCurrencyChange = (nextCurrency) => {
    hasManualCurrencyRef.current = true;
    setDetectingCurrency(false);
    setCurrency(nextCurrency);
    setError(null);
  };

  const renderBlurredPrice = () => (
    <span
      aria-label="Loading price"
      className="inline-block w-6 h-3.5 rounded bg-white/40 blur-[3px] animate-pulse align-middle"
    />
  );

  const handlePay = async () => {
    if (!clerkUser || detectingCurrency) return;
    setLoading(true);
    setError(null);

    try {
      const sdkLoaded = await loadRazorpaySdk();
      if (!sdkLoaded) {
        setError("Failed to load payment gateway. Please check your internet connection.");
        setLoading(false);
        return;
      }

      const orderData = await createPassOrder(clerkUser.id, resourceType, resourceId, currency);
      if (!orderData.success || !orderData.orderId) {
        setError(orderData.message || `Failed to initialize ${priceLabel} download pass order.`);
        setLoading(false);
        return;
      }

      const options = {
        key: orderData.keyId,
        amount: orderData.amount,
        currency: orderData.currency || currency,
        name: "CareerSense ATS",
        description: `${priceLabel} ${actionType === "view" ? "Access Pass" : "Download Pass"} - ${resourceName}`,
        order_id: orderData.orderId,
        prefill: {
          name: clerkUser.fullName || clerkUser.firstName || "",
          email: clerkUser.primaryEmailAddress?.emailAddress || "",
        },
        theme: {
          color: "#0891b2",
        },
        handler: async function (response) {
          try {
            setLoading(true);
            const verifyRes = await verifyPassPayment({
              clerkId: clerkUser.id,
              resourceType,
              resourceId,
              currency: orderData.currency || currency,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            });

            if (verifyRes.success) {
              setLoading(false);
              try {
                const raw = window.localStorage.getItem("careersense_unlocked_reports") || "[]";
                const list = JSON.parse(raw);
                if (resourceId && Array.isArray(list) && !list.includes(String(resourceId))) {
                  list.push(String(resourceId));
                  window.localStorage.setItem("careersense_unlocked_reports", JSON.stringify(list));
                }
              } catch {}
              onSuccessDownload?.();
              onClose();
            } else {
              setError(verifyRes.message || "Payment verification failed.");
              setLoading(false);
            }
          } catch (vErr) {
            console.error("[Download Pass Verification Error]:", vErr);
            setError(`Error verifying ${priceLabel} download pass.`);
            setLoading(false);
          }
        },
        modal: {
          ondismiss: function () {
            setLoading(false);
          },
        },
      };

      const rzp = new window.Razorpay(options);
      rzp.open();
    } catch (err) {
      console.error("[Download pass error]:", err);
      setError(`Failed to initiate ${priceLabel} download pass.`);
      setLoading(false);
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
    >
      <div className="relative w-full max-w-[580px] overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-400 transition hover:bg-slate-200 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-cyan-50 text-cyan-600 border border-cyan-200 shadow-xs">
          {actionType === "view" ? (
            <ShieldCheck className="h-7 w-7" />
          ) : (
            <Download className="h-7 w-7" />
          )}
        </div>

        <div className="mt-4 text-center">
          <span className="inline-block rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-[10px] font-extrabold uppercase tracking-widest text-amber-800">
            ONE-TIME TRANSACTION FEE
          </span>
          <h3 className="mt-2 text-xl font-black tracking-tight text-slate-900">
            {actionType === "view"
              ? "Your ATS Report Is Ready to View"
              : "Your ATS Report Is Ready to Download"}
          </h3>
          <div className="mt-3 space-y-2 text-xs font-medium leading-relaxed text-slate-600">
            <p>
              A small transaction fee helps cover payment processing and platform operating costs, allowing us to keep CareerSense AI running smoothly and reliably.
            </p>
            <p>
              Pay once to unlock your report, with the flexibility to access and {actionType === "view" ? "view" : "download"} it again anytime.
            </p>
          </div>
        </div>

        <div className="mx-auto mt-5 grid max-w-[260px] grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => handleCurrencyChange("INR")}
            className={`flex items-center justify-center gap-2 rounded-lg py-1.5 text-xs font-bold transition cursor-pointer ${
              !detectingCurrency && currency === "INR"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 16" className="h-3.5 w-5 shrink-0 rounded-[2px] border border-slate-200/80" aria-hidden="true">
              <rect width="24" height="5.33" y="0" fill="#FF9933" />
              <rect width="24" height="5.34" y="5.33" fill="#FFFFFF" />
              <rect width="24" height="5.33" y="10.67" fill="#138808" />
              <circle cx="12" cy="8" r="1.8" fill="none" stroke="#000080" strokeWidth="0.7" />
            </svg>
            <span>INR</span>
          </button>
          <button
            type="button"
            onClick={() => handleCurrencyChange("USD")}
            className={`flex items-center justify-center gap-2 rounded-lg py-1.5 text-xs font-bold transition cursor-pointer ${
              !detectingCurrency && currency === "USD"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 16" className="h-3.5 w-5 shrink-0 rounded-[2px] border border-slate-200/80" aria-hidden="true">
              <rect width="24" height="16" fill="#FFFFFF" />
              <rect width="24" height="1.23" y="0" fill="#B22234" />
              <rect width="24" height="1.23" y="2.46" fill="#B22234" />
              <rect width="24" height="1.23" y="4.92" fill="#B22234" />
              <rect width="24" height="1.23" y="7.38" fill="#B22234" />
              <rect width="24" height="1.23" y="9.84" fill="#B22234" />
              <rect width="24" height="1.23" y="12.30" fill="#B22234" />
              <rect width="24" height="1.24" y="14.76" fill="#B22234" />
              <rect width="10.5" height="8.6" x="0" y="0" fill="#3C3B6E" />
              <circle cx="2.5" cy="2.2" r="0.6" fill="#FFFFFF" />
              <circle cx="5.2" cy="2.2" r="0.6" fill="#FFFFFF" />
              <circle cx="7.9" cy="2.2" r="0.6" fill="#FFFFFF" />
              <circle cx="3.8" cy="4.3" r="0.6" fill="#FFFFFF" />
              <circle cx="6.6" cy="4.3" r="0.6" fill="#FFFFFF" />
              <circle cx="2.5" cy="6.4" r="0.6" fill="#FFFFFF" />
              <circle cx="5.2" cy="6.4" r="0.6" fill="#FFFFFF" />
              <circle cx="7.9" cy="6.4" r="0.6" fill="#FFFFFF" />
            </svg>
            <span>USD</span>
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-center text-xs font-semibold text-rose-700">
            {error}
          </div>
        )}

        <div className="mt-6 flex flex-col-reverse sm:flex-row items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50 transition"
          >
            Cancel
          </button>

          {!clerkUser ? (
            <SignInButton mode="modal">
              <button
                type="button"
                disabled={detectingCurrency}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0B3B59] px-6 py-2.5 text-xs font-bold text-white shadow-md hover:bg-[#124b6e] transition disabled:opacity-60"
              >
                <span>
                  Sign In to Pay {detectingCurrency ? renderBlurredPrice() : priceLabel} & {actionType === "view" ? "View" : "Download"}
                </span>
                <ArrowUpRight className="h-4 w-4" />
              </button>
            </SignInButton>
          ) : (
            <button
              type="button"
              onClick={handlePay}
              disabled={loading || detectingCurrency}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0B3B59] to-[#0A64F4] px-6 py-2.5 text-xs font-bold text-white shadow-md hover:brightness-110 active:scale-95 transition disabled:opacity-60"
            >
              <span>
                {loading ? (
                  "Opening Checkout..."
                ) : (
                  <>
                    Pay {detectingCurrency ? renderBlurredPrice() : priceLabel} & {actionType === "view" ? "View" : "Download"}
                  </>
                )}
              </span>
              <ArrowUpRight className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="mt-5 border-t border-slate-100 pt-3 text-center">
          <a
            href="https://careersenseai.com/pricing"
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClose}
            className="inline-flex items-center justify-center gap-1.5 text-[11px] font-semibold text-slate-500 hover:text-[#0A64F4] transition whitespace-nowrap"
          >
            <Zap className="h-3.5 w-3.5 text-amber-500 fill-amber-500 shrink-0" />
            <span>Want unlimited report downloads? Explore our Student Plan</span>
            <ArrowRight className="h-3 w-3 shrink-0" />
          </a>
        </div>
      </div>
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(modalContent, document.body);
  }

  return modalContent;
}
