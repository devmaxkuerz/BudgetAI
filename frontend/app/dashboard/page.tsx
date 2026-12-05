"use client";

import Link from "next/link";
import { useState } from "react";
import { formatReceiptAmount, quantities, receiptMetrics, useReceipts } from "../receipt-data";

const pageSize = 12;
const action = "inline-flex rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800";

export default function Dashboard() {
  const { receipts, apiBase, error, retry } = useReceipts();
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const summary = receipts ? receiptMetrics(receipts) : null;

  return (
    <main className="min-h-screen bg-[#f0f5f2] font-sans text-slate-950">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-12">
        <header className="mb-6 flex flex-wrap items-end justify-between gap-5 rounded-3xl bg-linear-to-br from-[#102b24] via-[#154437] to-[#25634c] px-6 py-7 text-white sm:px-9 sm:py-9">
          <div>
            <p className="mb-2 text-sm font-semibold text-emerald-200">BudgetAI</p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-5xl">Dashboard</h1>
          </div>
          <nav aria-label="Dashboard" className="flex flex-wrap gap-2">
            <Link href="/statistics" className="rounded-full border border-white/35 px-5 py-3 text-sm font-semibold text-white hover:bg-white/15">
              Statistiken
            </Link>
            <Link href="/upload" className="rounded-full bg-white px-5 py-3 text-sm font-semibold text-emerald-950 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
              + Neuer Beleg
            </Link>
          </nav>
        </header>

        {summary && (
          <dl className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {summary.map(({ label, value }) => (
              <div key={label} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <dt className="text-sm font-medium text-slate-600">{label}</dt>
                <dd className="mt-2 break-words text-xl font-bold tracking-tight text-emerald-950 tabular-nums sm:text-2xl">{value}</dd>
              </div>
            ))}
          </dl>
        )}

        <h2 className="mb-4 text-2xl font-semibold tracking-tight">Letzte Einkäufe</h2>
        {error && (
          <div className="rounded-2xl bg-red-50 p-4 text-red-800">
            <p role="alert">{error}</p>
            <button type="button" onClick={retry} className="mt-2 font-semibold underline">Erneut versuchen</button>
          </div>
        )}
        {!receipts && !error && <p role="status" className="text-slate-600">Belege werden geladen …</p>}
        {receipts?.length === 0 && <p className="rounded-2xl border border-slate-200 bg-white p-5 text-slate-600">Du hast noch keine Belege gespeichert.</p>}

        <div className="grid gap-4 lg:grid-cols-2">
          {receipts?.slice(0, visibleCount).map((receipt) => {
            const imageUrl = receipt.image_path && `${apiBase}/${receipt.image_path.replaceAll("\\", "/")}`;
            const purchaseDateTime = [receipt.purchase_date, receipt.purchase_time].filter(Boolean).join(" · ");

            return (
              <article key={receipt.id} className="flex min-w-0 flex-col rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <div className="min-w-0">
                    <h3 className="break-words text-xl font-semibold">{receipt.store || "Geschäft unbekannt"}</h3>
                    <p className="mt-1 text-sm text-slate-600">
                      Beleg-ID {receipt.id} · {purchaseDateTime || "Datum unbekannt"}
                    </p>
                  </div>
                  <div>
                    <p className="text-lg font-bold text-emerald-950 tabular-nums">
                      {formatReceiptAmount(receipt.total, receipt.currency)}
                    </p>
                    <p className="text-sm text-slate-600">{receipt.products?.length ?? 0} Positionen</p>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-2 text-xs font-medium">
                  {receipt.processing_method && <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">{receipt.processing_method}</span>}
                  {receipt.ai_processed && <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-950">KI verarbeitet</span>}
                </div>

                {receipt.products?.length > 0 && (
                  <ul aria-label="Produkte" className="mt-4 divide-y divide-slate-200 border-t border-slate-200 text-sm">
                    {receipt.products.map((product, index) => (
                      <li key={index} className="flex items-start justify-between gap-4 py-2.5">
                        <div>
                          <p>{quantities.format(product.quantity ?? 1)}× {product.name || "Unlesbar"}</p>
                          {(product.brand || product.category) && (
                            <p className="mt-0.5 text-xs text-slate-600">{[product.brand, product.category].filter(Boolean).join(" · ")}</p>
                          )}
                        </div>
                        <span className="shrink-0 tabular-nums">{formatReceiptAmount(product.price, receipt.currency)}</span>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="mt-auto flex flex-wrap gap-2 pt-4">
                  <Link href={`/receipt/${receipt.id}`} prefetch={false} aria-label={`Details zu Beleg ${receipt.id}`} className={action}>
                    Details
                  </Link>
                  {imageUrl && <a href={imageUrl} target="_blank" rel="noreferrer" className={action}>Originalbeleg</a>}
                </div>
              </article>
            );
          })}
        </div>
        {receipts && receipts.length > visibleCount && (
          <button type="button" className={`mt-5 bg-white ${action}`} onClick={() => setVisibleCount((count) => count + pageSize)}>
            Weitere Belege anzeigen
          </button>
        )}
      </div>
    </main>
  );
}
