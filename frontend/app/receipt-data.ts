"use client";

import { useEffect, useState } from "react";

export type ReceiptCurrency = "CHF" | "EUR";
export type CurrencyTotals = Partial<Record<ReceiptCurrency, number>>;

export type Receipt = {
  id: number;
  store: string | null;
  purchase_date: string | null;
  purchase_time: string | null;
  payment_method: string | null;
  total: number | null;
  currency?: ReceiptCurrency | null;
  image_path: string | null;
  ocr_confidence: number | null;
  ai_processed: boolean;
  processing_method: string | null;
  products: { name: string | null; quantity?: number | null; price: number | null; brand: string | null; category: string | null }[];
};

const amountFormats = {
  CHF: new Intl.NumberFormat("de-CH", { style: "currency", currency: "CHF", currencyDisplay: "code" }),
  EUR: new Intl.NumberFormat("de-CH", { style: "currency", currency: "EUR", currencyDisplay: "code" }),
};
export const quantities = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 6 });

export function formatReceiptAmount(amount: number | null, currency?: ReceiptCurrency | null) {
  if (amount == null) return "—";
  return amountFormats[currency === "EUR" ? "EUR" : "CHF"].format(amount);
}

export function addReceiptTotal(totals: CurrencyTotals, receipt: Receipt) {
  if (receipt.total == null) return totals;
  const currency = receipt.currency === "EUR" ? "EUR" : "CHF";
  totals[currency] = (totals[currency] ?? 0) + receipt.total;
  return totals;
}

export function formatCurrencyTotals(totals: CurrencyTotals) {
  const currencies = Object.keys(totals) as ReceiptCurrency[];
  return currencies.sort().map((currency) => formatReceiptAmount(totals[currency] ?? 0, currency)).join(" · ") || "—";
}

export function getApiBase() {
  const configured = process.env.NEXT_PUBLIC_BUDGETAI_API_URL?.trim();
  return configured ? configured.replace(/\/+$/, "") : `http://${window.location.hostname}:8000`;
}

export async function fetchReceipts(apiBase: string, signal: AbortSignal): Promise<Receipt[]> {
  const response = await fetch(`${apiBase}/receipts`, { signal, cache: "no-store" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const data = await response.json();
  if (!Array.isArray(data)) throw new Error("Ungültige Belegliste");
  return data;
}

export function useReceipts() {
  const [result, setResult] = useState<{ receipts: Receipt[]; apiBase: string } | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const apiBase = getApiBase();

    async function load() {
      try {
        const receipts = await fetchReceipts(apiBase, controller.signal);
        if (!controller.signal.aborted) {
          setResult({ receipts: receipts.sort((a, b) => b.id - a.id), apiBase });
        }
      } catch {
        if (!controller.signal.aborted) {
          setError(`Die Belege konnten nicht geladen werden. Prüfe, ob das Backend unter ${apiBase} läuft.`);
        }
      }
    }

    void load();
    return () => controller.abort();
  }, [attempt]);

  function retry() {
    setError("");
    setAttempt((current) => current + 1);
  }

  return { receipts: result?.receipts, apiBase: result?.apiBase, error, retry };
}

export function receiptMetrics(receipts: Receipt[]) {
  return [
    { label: "Gesamtausgaben", value: formatCurrencyTotals(receipts.reduce(addReceiptTotal, {})) },
    { label: "Belege", value: receipts.length },
    { label: "KI verarbeitet", value: receipts.filter((receipt) => receipt.ai_processed).length },
    { label: "OCR-Prüfwert unter 80 %", value: receipts.filter((receipt) => receipt.ocr_confidence != null && receipt.ocr_confidence < 80).length },
  ];
}
