"use client";

import Link from "next/link";
import { useState } from "react";
import { addReceiptTotal, formatCurrencyTotals, formatReceiptAmount, receiptMetrics, useReceipts, type CurrencyTotals, type Receipt, type ReceiptCurrency } from "../receipt-data";

const unknown = "unknown";
const monthFormat = new Intl.DateTimeFormat("de-CH", { month: "long", year: "numeric", timeZone: "UTC" });
const fieldClass = "mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm focus-visible:outline-2 focus-visible:outline-emerald-700";

function receiptMonth(date: string | null) {
  const value = date?.trim() ?? "";
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const local = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(value);
  const parts = iso ? [iso[1], iso[2], iso[3]] : local ? [local[3], local[2], local[1]] : null;
  if (!parts) return unknown;

  const normalized = parts.map((part) => part.padStart(2, "0")).join("-");
  const parsed = new Date(`${normalized}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== normalized) return unknown;
  return normalized.slice(0, 7);
}

function monthLabel(month: string) {
  return month === unknown ? "Ohne gültiges Datum" : monthFormat.format(new Date(`${month}-01T00:00:00Z`));
}

function storeName(receipt: Receipt) {
  return receipt.store?.trim() || "Geschäft unbekannt";
}

function normalizeSearch(value: string) {
  return value.toLocaleLowerCase("de-CH").normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ß", "ss");
}

function matchesSearch(receipt: Receipt, month: string, terms: string[]) {
  if (!terms.length) return true;
  const text = normalizeSearch([
    receipt.id, storeName(receipt), receipt.purchase_date, monthLabel(month),
    receipt.total == null ? "" : formatReceiptAmount(receipt.total, receipt.currency),
    ...(receipt.products ?? []).flatMap((product) => [product.name, product.brand, product.category]),
  ].join(" "));
  return terms.every((term) => text.includes(term));
}

function summarize(receipts: Receipt[], group: (receipt: Receipt) => string) {
  const totals = new Map<string, { receiptIds: number[]; totals: CurrencyTotals }>();
  for (const receipt of receipts) {
    const key = group(receipt);
    const entry = totals.get(key) ?? { receiptIds: [], totals: {} };
    entry.receiptIds.push(receipt.id);
    addReceiptTotal(entry.totals, receipt);
    totals.set(key, entry);
  }
  return [...totals].map(([key, entry]) => ({ key, ...entry }));
}

function newestMonthFirst(a: string, b: string) {
  if (a === b) return 0;
  if (a === unknown) return 1;
  if (b === unknown) return -1;
  return b.localeCompare(a);
}

function SummaryTable({ id, title, column, rows }: {
  id: string;
  title: string;
  column: string;
  rows: (ReturnType<typeof summarize>[number] & { label: string })[];
}) {
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
      <h2 id={id} className="mb-4 text-xl font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-600">Keine Belege für diese Auswahl.</p>
      ) : (
        <div className="overflow-x-auto">
          <table aria-labelledby={id} className="w-full text-sm">
            <thead className="border-b border-slate-200 text-slate-600">
              <tr>
                <th scope="col" className="py-2 pr-3 text-left">{column}</th>
                <th scope="col" className="px-3 py-2 text-right">Belege</th>
                <th scope="col" className="px-3 py-2 text-left">Beleg-IDs</th>
                <th scope="col" className="py-2 pl-3 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {rows.map(({ key, label, receiptIds, totals }) => (
                <tr key={key}>
                  <th scope="row" className="py-3 pr-3 text-left font-medium">{label}</th>
                  <td className="px-3 py-3 text-right tabular-nums">{receiptIds.length}</td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap gap-x-2 gap-y-1">
                      {receiptIds.map((id) => (
                        <Link key={id} href={`/receipt/${id}`} aria-label={`Beleg ${id} öffnen`} className="font-medium text-emerald-800 underline underline-offset-2">
                          #{id}
                        </Link>
                      ))}
                    </div>
                  </td>
                  <td className="whitespace-nowrap py-3 pl-3 text-right font-semibold tabular-nums">
                    {formatCurrencyTotals(totals)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function StatisticsPage() {
  const { receipts, error, retry } = useReceipts();
  const [query, setQuery] = useState("");
  const [month, setMonth] = useState("");
  const [store, setStore] = useState("");
  const data = receipts ?? [];
  const months = [...new Set(data.map((receipt) => receiptMonth(receipt.purchase_date)))].sort(newestMonthFirst);
  const businesses = [...new Set(data.map(storeName))].sort((a, b) => a.localeCompare(b, "de-CH"));
  const terms = normalizeSearch(query.trim()).split(/\s+/).filter(Boolean);
  const filtersActive = Boolean(terms.length || month || store);

  const filtered = data.filter((receipt) => {
    const dateMonth = receiptMonth(receipt.purchase_date);
    return (!month || dateMonth === month) &&
      (!store || storeName(receipt) === store) &&
      matchesSearch(receipt, dateMonth, terms);
  });

  const byMonth = summarize(filtered, (receipt) => receiptMonth(receipt.purchase_date))
    .sort((a, b) => newestMonthFirst(a.key, b.key))
    .map((entry) => ({ ...entry, label: monthLabel(entry.key) }));
  const storeGroups = summarize(filtered, storeName);
  const currencies = new Set(storeGroups.flatMap((entry) => Object.keys(entry.totals) as ReceiptCurrency[]));
  const singleCurrency = currencies.size === 1 ? [...currencies][0] : undefined;
  const byStore = storeGroups
    .sort((a, b) =>
      (singleCurrency ? (b.totals[singleCurrency] ?? 0) - (a.totals[singleCurrency] ?? 0) : 0)
      || a.key.localeCompare(b.key, "de-CH"),
    )
    .map((entry) => ({ ...entry, label: entry.key }));

  function clearFilters() {
    setQuery("");
    setMonth("");
    setStore("");
  }

  return (
    <main className="min-h-screen bg-[#f0f5f2] font-sans text-slate-950">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-12">
        <header className="mb-6 flex flex-wrap items-end justify-between gap-5 rounded-3xl bg-linear-to-br from-[#102b24] via-[#154437] to-[#25634c] px-6 py-7 text-white sm:px-9 sm:py-9">
          <div>
            <p className="mb-2 text-sm font-semibold text-emerald-200">BudgetAI</p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-5xl">Statistiken</h1>
          </div>
          <Link href="/dashboard" className="rounded-full border border-white/35 px-5 py-3 text-sm font-semibold hover:bg-white/15">
            <span aria-hidden="true" className="mr-2">←</span>Dashboard
          </Link>
        </header>

        {error && (
          <div className="rounded-2xl bg-red-50 p-4 text-red-800">
            <p role="alert">{error}</p>
            <button type="button" onClick={retry} className="mt-2 font-semibold underline">Erneut versuchen</button>
          </div>
        )}
        {!receipts && !error && <p role="status" className="text-slate-600">Statistiken werden geladen …</p>}

        {receipts && (
          <>
            <section aria-label="Belege filtern" className="mb-5 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
                <label className="text-sm font-semibold">
                  Belege suchen
                  <input type="search" placeholder="Geschäft, Produkt, Datum oder Beleg-ID" value={query} onChange={(event) => setQuery(event.target.value)} className={fieldClass} />
                </label>
                <label className="text-sm font-semibold">
                  Monat
                  <select value={month} onChange={(event) => setMonth(event.target.value)} className={fieldClass}>
                    <option value="">Alle Monate</option>
                    {months.map((option) => <option key={option} value={option}>{monthLabel(option)}</option>)}
                  </select>
                </label>
                <label className="text-sm font-semibold">
                  Geschäft
                  <select value={store} onChange={(event) => setStore(event.target.value)} className={fieldClass}>
                    <option value="">Alle Geschäfte</option>
                    {businesses.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                </label>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
                <p role="status" className="text-slate-600">{filtered.length} von {receipts.length} Belegen</p>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {filtersActive && (
                    <button type="button" onClick={clearFilters} className="font-semibold text-emerald-800 underline underline-offset-4">
                      Filter zurücksetzen
                    </button>
                  )}
                  {filtered.length > 0 && (
                    <a href="#receipt-list" className="font-semibold text-emerald-800 underline underline-offset-4">
                      {filtersActive ? "Passende Belege anzeigen" : "Alle Belege anzeigen"}
                    </a>
                  )}
                </div>
              </div>
            </section>

            <dl className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {receiptMetrics(filtered).map(({ label, value }) => (
                <div key={label} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                  <dt className="text-sm font-medium text-slate-600">{label}</dt>
                  <dd className="mt-2 break-words text-xl font-bold tracking-tight text-emerald-950 tabular-nums sm:text-2xl">{value}</dd>
                </div>
              ))}
            </dl>

            <div className="grid gap-4 lg:grid-cols-2">
              <SummaryTable id="by-month" title="Monatsauswertung" column="Monat" rows={byMonth} />
              <SummaryTable id="by-store" title="Ausgaben nach Geschäft" column="Geschäft" rows={byStore} />
            </div>

            {filtered.some((receipt) => receipt.total == null) && (
              <p className="mt-3 text-sm text-slate-600">Die Summen berücksichtigen Belege mit bekanntem Total.</p>
            )}

            <section id="receipt-list" aria-labelledby="receipt-list-title" className="mt-4 scroll-mt-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
              <h2 id="receipt-list-title" className="mb-2 text-xl font-semibold">
                {filtersActive ? "Passende Belege" : "Alle Belege"}
              </h2>
              {filtered.length > 0 ? (
                <ul className="divide-y divide-slate-200">
                  {filtered.map((receipt) => (
                    <li key={receipt.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                      <Link href={`/receipt/${receipt.id}`} className="font-semibold text-emerald-800 underline underline-offset-4">
                        {storeName(receipt)} · Beleg {receipt.id}
                      </Link>
                      <span className="text-slate-600">
                        {receipt.purchase_date || "Datum unbekannt"} · {formatReceiptAmount(receipt.total, receipt.currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-600">
                  {filtersActive ? "Keine Belege für diese Auswahl." : "Du hast noch keine Belege gespeichert."}
                </p>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
