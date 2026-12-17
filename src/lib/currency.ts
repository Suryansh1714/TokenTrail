import { getUsdToInrRate } from "./env";
import type { CurrencyCode } from "./types";

export function formatMoney(usdAmount: number, currency: CurrencyCode = "INR"): string {
  const safeUsd = Number.isFinite(usdAmount) ? usdAmount : 0;

  if (currency === "INR") {
    const inr = safeUsd * getUsdToInrRate();
    const decimals = inr > 0 && inr < 1 ? 3 : 2;
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(inr);
  }

  const decimals = safeUsd > 0 && safeUsd < 0.01 ? 5 : 2;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safeUsd);
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-IN").format(Math.round(value));
}
