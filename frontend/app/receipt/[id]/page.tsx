"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { fetchReceipts, formatReceiptAmount, getApiBase, quantities, type Receipt } from "../../receipt-data";

export default function ReceiptPage() {
  return (
    <Suspense fallback={
      <main className="min-h-screen bg-[#f0f5f2] font-sans text-slate-950">
        <div className="mx-auto max-w-3xl px-4 py-6 sm:px-8 sm:py-12">
          <p role="status" className="text-slate-600">Beleg wird geladen …</p>
        </div>
      </main>
    }>
      <ReceiptDetail />
    </Suspense>
  );
}

function ReceiptDetail() {
  const { id } = useParams<{ id: string }>();
  const [result, setResult] = useState<{ id: string; receipt?: Receipt; imageUrl?: string; error?: string }>();

  useEffect(() => {
    const controller = new AbortController();
    const apiBase = getApiBase();
    async function loadReceipt() {
      try {
        const receipts = await fetchReceipts(apiBase, controller.signal);
        if (!controller.signal.aborted) {
          const receipt = receipts.find((item) => item.id === Number(id));
          const imageUrl = receipt?.image_path
            ? `${apiBase}/${receipt.image_path.replaceAll("\\", "/")}`
            : undefined;
          setResult({ id, receipt, imageUrl });
        }
      } catch {
        if (!controller.signal.aborted) setResult({ id, error: "Der Beleg konnte nicht geladen werden." });
      }
    }
    void loadReceipt();
    return () => controller.abort();
  }, [id]);

  const current = result?.id === id ? result : undefined;
  const receipt = current?.receipt;
  const imageUrl = current?.imageUrl;

  return (
    <main className="min-h-screen bg-[#f0f5f2] font-sans text-slate-950">
      <div className="mx-auto max-w-3xl px-4 py-6 sm:px-8 sm:py-12">
        <header className="mb-6 flex flex-wrap items-end justify-between gap-5 rounded-3xl bg-linear-to-br from-[#102b24] via-[#154437] to-[#25634c] px-6 py-7 text-white sm:px-9 sm:py-9">
          <div className="min-w-0">
            <p className="mb-2 text-sm font-semibold text-emerald-200">Beleg {id}</p>
            <h1 className="break-words text-3xl font-semibold tracking-tight sm:text-5xl">{receipt?.store || "Belegdetails"}</h1>
          </div>
          <Link href="/dashboard" className="rounded-full border border-white/35 px-4 py-2 text-sm font-medium hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
            <span aria-hidden="true" className="mr-2">←</span>Dashboard
          </Link>
        </header>

        {!current && <p role="status" className="text-slate-600">Beleg wird geladen …</p>}
        {current && !receipt && <p role="alert" className="rounded-2xl bg-red-50 p-4 text-red-800">{current.error || "Beleg nicht gefunden."}</p>}

        {receipt && (
          <>
            <section aria-label="Belegdaten" className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
              <dl className="grid gap-3 sm:grid-cols-2">
                {[{ label: "Datum", value: receipt.purchase_date }, { label: "Uhrzeit", value: receipt.purchase_time }, { label: "Zahlungsart", value: receipt.payment_method }].map(({ label, value }) => (
                  <div key={label} className="rounded-2xl bg-slate-100 p-4">
                    <dt className="text-sm text-slate-600">{label}</dt>
                    <dd className="mt-1 font-medium">{value || "—"}</dd>
                  </div>
                ))}
                <div className="rounded-2xl bg-emerald-100 p-4 text-emerald-950">
                  <dt className="text-sm font-medium">Total</dt>
                  <dd className="mt-1 text-xl font-bold tabular-nums">{formatReceiptAmount(receipt.total, receipt.currency)}</dd>
                </div>
              </dl>
              {imageUrl && (
                <a href={imageUrl} target="_blank" rel="noreferrer" className="mt-5 inline-flex rounded-xl bg-emerald-800 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-900">
                  Originalbeleg ansehen
                </a>
              )}
            </section>

            <section className="mt-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
              <h2 className="mb-3 text-xl font-semibold tracking-tight">Produkte</h2>
              {receipt.products?.length > 0 ? (
                <ul className="divide-y divide-slate-200">
                  {receipt.products.map((product, index) => (
                    <li key={index} className="flex justify-between gap-4 py-3">
                      <span>{quantities.format(product.quantity ?? 1)}× {product.name || "Unlesbar"}</span>
                      <span className="shrink-0 tabular-nums">{formatReceiptAmount(product.price, receipt.currency)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-600">Für diesen Beleg sind keine Produkte gespeichert.</p>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
