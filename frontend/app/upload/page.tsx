"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { formatReceiptAmount, getApiBase, quantities, type ReceiptCurrency } from "../receipt-data";

type UploadResult = {
  receipt_id?: number;
  draft_id?: string;
  needs_review: boolean;
  ocr_confidence: number | null;
  products_found: number;
  review_reason?: "low_confidence" | "confirm_ocr";
  ocr_preview?: ReviewResult | null;
};

type ReviewResult = {
  store: string | null;
  date: string | null;
  total: number | string | null;
  currency?: ReceiptCurrency | null;
  items: { name: string | null; quantity?: number | string | null; price: number | string | null }[];
};

const primaryButton =
  "rounded-xl bg-emerald-800 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButton =
  "rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800 disabled:cursor-not-allowed disabled:opacity-50";
const reviewInput =
  "mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-slate-950 focus-visible:outline-2 focus-visible:outline-emerald-700";

function formatAmount(amount: ReviewResult["total"], currency: ReviewResult["currency"]) {
  return formatReceiptAmount(typeof amount === "number" ? amount : null, currency);
}

function parseAmount(amount: ReviewResult["total"]) {
  if (typeof amount !== "string") return amount;
  const value = amount.trim().replace(/[−–]/g, "-").replace(",", ".");
  if (value === "") return null;
  if (/^[+\-]?\d+\.-$/.test(value)) return Number(value.slice(0, -2));
  if (/^\d+(?:\.\d+)?\s*-$/.test(value)) return -Number(value.slice(0, -1));
  return Number(value);
}

function parseQuantity(quantity: ReviewResult["items"][number]["quantity"]) {
  if (typeof quantity !== "string") return quantity ?? 1;
  const match = /^(?:[x×]\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)(?:\s*[x×])?)$/i.exec(quantity.trim());
  return match ? Number((match[1] ?? match[2]).replace(",", ".")) : NaN;
}

function compareTotal(vision: ReviewResult) {
  const total = parseAmount(vision.total);
  const prices = vision.items.map((item) => parseAmount(item.price));
  if (
    total === null || !Number.isFinite(total) ||
    prices.length === 0 || !prices.every((price): price is number => price !== null && Number.isFinite(price))
  ) return null;

  const subtotalCents = prices.reduce((sum, price) => sum + Math.round(price * 100), 0);
  return {
    subtotal: subtotalCents / 100,
    difference: (Math.round(total * 100) - subtotalCents) / 100,
  };
}

export default function UploadPage() {
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [useAi, setUseAi] = useState(false);
  const [upload, setUpload] = useState<UploadResult | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [visionError, setVisionError] = useState("");
  const [vision, setVision] = useState<ReviewResult | null>(null);
  const [reviewSource, setReviewSource] = useState<"OCR" | "VISION">("VISION");
  const [isUploading, setIsUploading] = useState(false);
  const [isVisionLoading, setIsVisionLoading] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const busy = isUploading || isVisionLoading || isSaving;
  const draftId = upload?.draft_id;
  const reviewPending = Boolean(draftId && !upload?.receipt_id);

  const comparison = vision && reviewPending ? compareTotal(vision) : null;

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function selectFile(nextFile: File | null) {
    setFile(nextFile);
    setPreviewUrl(nextFile ? URL.createObjectURL(nextFile) : null);
    setPreviewFailed(false);
    setUpload(null);
    setUploadError("");
    setVision(null);
    setVisionError("");
    setIsEditing(false);
    setSaveError("");
  }

  async function uploadReceipt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const selectedFile = fileInput.current?.files?.[0];
    if (!selectedFile) {
      setUploadError("Bitte wähle zuerst ein Belegfoto aus.");
      return;
    }

    const apiBase = getApiBase();
    setIsUploading(true);
    setUpload(null);
    setUploadError("");
    setVision(null);
    setVisionError("");
    setIsEditing(false);
    setSaveError("");

    try {
      const body = new FormData();
      body.append("file", selectedFile);
      body.append("use_ai", String(useAi));

      const response = await fetch(`${apiBase}/receipts/upload`, {
        method: "POST",
        body,
      });

      if (!response.ok) {
        const error = await response.json().catch(() => null);
        setUploadError(
          typeof error?.detail === "string"
            ? error.detail
            : `Der Upload ist fehlgeschlagen (HTTP ${response.status}).`,
        );
        return;
      }

      const result: UploadResult = await response.json();
      setUpload(result);
      setVision(result.ocr_preview ?? null);
      setReviewSource(result.ocr_preview ? "OCR" : "VISION");
    } catch (error) {
      console.error(error);
      setUploadError(`Das Foto konnte nicht übertragen werden. Prüfe, ob das Backend unter ${apiBase} vom Handy erreichbar ist.`);
    } finally {
      setIsUploading(false);
    }
  }

  async function runVision() {
    if (!draftId || busy) return;

    setIsVisionLoading(true);
    setVisionError("");

    try {
      const body = new FormData();
      body.append("draft_id", draftId);

      const response = await fetch(`${getApiBase()}/receipts/vision`, {
        method: "POST",
        body,
      });

      if (!response.ok) {
        setVisionError(`Die KI-Analyse ist fehlgeschlagen (HTTP ${response.status}).`);
        return;
      }

      const result: { success: boolean; vision?: ReviewResult } = await response.json();
      if (!result.success || !result.vision || !Array.isArray(result.vision.items)) {
        setVisionError("Die KI-Analyse hat keine auswertbaren Belegdaten geliefert.");
        return;
      }

      setVision(result.vision);
      setReviewSource("VISION");
      setIsEditing(false);
      setSaveError("");
    } catch (error) {
      console.error(error);
      setVisionError("Die KI-Analyse konnte nicht abgeschlossen werden.");
    } finally {
      setIsVisionLoading(false);
    }
  }

  async function acceptReview() {
    if (!draftId || !vision || busy || !reviewPending) return;

    const review = {
      ...vision,
      source: reviewSource,
      total: parseAmount(vision.total),
      items: vision.items.map((item) => ({
        ...item,
        quantity: parseQuantity(item.quantity),
        price: parseAmount(item.price),
      })),
    };
    const amounts = [review.total, ...review.items.map((item) => item.price)];
    if (amounts.some((amount) => amount !== null && !Number.isFinite(amount))) {
      setSaveError("Bitte gib für das Total und die Preise gültige Zahlen ein.");
      return;
    }
    if (review.items.some(({ quantity }) => !Number.isFinite(quantity) || quantity <= 0)) {
      setSaveError("Bitte gib für jede Position eine Menge grösser als 0 ein.");
      return;
    }

    setIsSaving(true);
    setSaveError("");
    try {
      const response = await fetch(`${getApiBase()}/receipts/drafts/${draftId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(review),
      });
      if (!response.ok) {
        setSaveError(
          response.status === 404
            ? "Der Entwurf ist nicht mehr verfügbar. Bitte lade den Beleg erneut hoch."
            : `Der Beleg konnte nicht gespeichert werden (HTTP ${response.status}).`,
        );
        return;
      }

      const result: { receipt_id: number } = await response.json();
      setUpload((current) => current && { ...current, receipt_id: result.receipt_id });
      setVision(review);
      setIsEditing(false);
    } catch (error) {
      console.error(error);
      setSaveError("Das Speichern konnte nicht bestätigt werden. Bitte versuche es erneut.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#f0f5f2] font-sans text-slate-950">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-12">
        <header className="relative mb-6 overflow-hidden rounded-3xl bg-linear-to-br from-[#102b24] via-[#154437] to-[#25634c] px-6 py-7 text-white sm:px-9 sm:py-9">
          <div aria-hidden="true" className="pointer-events-none absolute -right-20 -bottom-28 size-72 rounded-full border border-white/15 bg-white/5" />
          <div aria-hidden="true" className="pointer-events-none absolute -right-32 -bottom-40 size-96 rounded-full border border-white/10" />
          <div className="relative flex flex-wrap items-end justify-between gap-5">
            <div>
              <p className="mb-2 text-sm font-semibold text-emerald-200">BudgetAI</p>
              <h1 className="text-3xl font-semibold tracking-tight sm:text-5xl">Beleg hochladen</h1>
            </div>
            <Link
              href="/dashboard"
              className="rounded-full border border-white/35 px-4 py-2 text-sm font-medium hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <span aria-hidden="true" className="mr-2">←</span>Dashboard
            </Link>
          </div>
        </header>

        <form onSubmit={uploadReceipt} method="post" aria-label="Datei hochladen" className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
          <div className="rounded-2xl border border-dashed border-emerald-700/40 bg-emerald-50/60 p-5">
            <label htmlFor="receipt-file" className="block font-semibold text-emerald-950">
              Belegfoto auswählen
            </label>
            <input
              id="receipt-file"
              ref={fileInput}
              type="file"
              accept="image/*,.heic,.heif"
              disabled={busy}
              required
              onChange={(event) => selectFile(event.currentTarget.files?.[0] ?? null)}
              className="mt-3 block w-full min-w-0 text-sm text-slate-700 file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-white file:px-3 file:py-2 file:font-semibold file:text-emerald-900 disabled:opacity-60"
            />
            {file && <p className="mt-2 break-all text-sm text-slate-600">Ausgewählt: {file.name}</p>}
          </div>

          <label className="mt-5 flex items-center gap-3 text-sm font-medium text-slate-700">
            <input
              type="checkbox"
              className="size-4 accent-emerald-800"
              checked={useAi}
              disabled={busy}
              onChange={(event) => setUseAi(event.target.checked)}
            />
            Erkannte Produkte mit KI klassifizieren
          </label>

          <button
            type="submit"
            disabled={busy}
            className={`mt-5 w-full sm:w-auto ${primaryButton}`}
          >
            {isUploading ? "Wird hochgeladen …" : "Hochladen"}
          </button>

          {uploadError && <p role="alert" className="mt-4 text-sm text-red-800">{uploadError}</p>}
        </form>

        {upload?.receipt_id && (
          <p role="status" className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 font-medium text-emerald-950">
            <span aria-hidden="true" className="mr-2">✓</span>Beleg gespeichert (ID {upload.receipt_id}).
          </p>
        )}

        {upload?.needs_review && reviewPending && (!vision || (
          reviewSource === "OCR" && (upload.review_reason === "low_confidence" || upload.products_found === 0)
        )) && (
          <section aria-labelledby="ocr-review-title" className="mt-4 rounded-3xl border border-amber-300 bg-amber-50 p-5 text-amber-950 sm:p-7">
            <h2 id="ocr-review-title" className="text-lg font-semibold">
              {upload.products_found === 0 ? "Keine Produkte automatisch erkannt" : "OCR-Ergebnis prüfen"}
            </h2>
            <p className="mt-2 text-sm">
              {upload.products_found === 0
                ? "Ergänze die Positionen von Hand oder lasse KI Vision das Foto auswerten."
                : "Prüfe fehlende Angaben und vergleiche die erkannten Positionen mit dem Belegtotal."}
            </p>
            {!vision && upload.ocr_confidence != null && (
              <p className="mt-2 text-sm">OCR-Prüfwert: {upload.ocr_confidence} %</p>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              {vision && (
                <a
                  href="#vision-title"
                  aria-disabled={busy}
                  onClick={(event) => {
                    if (busy) {
                      event.preventDefault();
                      return;
                    }
                    setIsEditing(true);
                  }}
                  className={secondaryButton}
                >
                  {upload.products_found === 0 ? "Produkte manuell ergänzen" : "Belegdaten manuell korrigieren"}
                </a>
              )}
              <button
                type="button"
                onClick={runVision}
                disabled={busy}
                className={primaryButton}
              >
                KI Vision verwenden
              </button>
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                disabled={busy}
                className={secondaryButton}
              >
                Neues Foto
              </button>
            </div>
            {isVisionLoading && <p role="status" className="mt-3 text-sm">Die KI analysiert den Beleg …</p>}
            {visionError && <p role="alert" className="mt-3 text-sm text-red-800">{visionError}</p>}
          </section>
        )}

        {vision && (
          <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            {previewUrl && (
              <section aria-labelledby="receipt-preview-title" className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm lg:sticky lg:top-4">
                <h2 id="receipt-preview-title" className="mb-3 font-semibold">Originalbeleg</h2>
                {previewFailed ? (
                  <p className="text-sm text-slate-600">Die Vorschau ist für dieses Foto nicht verfügbar.</p>
                ) : (
                  <div className="relative h-72 overflow-hidden rounded-xl bg-slate-100 lg:h-[65vh]">
                    <Image
                      src={previewUrl}
                      alt="Vorschau des ausgewählten Belegfotos"
                      fill
                      unoptimized
                      className="object-contain"
                      onError={() => setPreviewFailed(true)}
                    />
                  </div>
                )}
                <a
                  href={previewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-block text-sm font-semibold text-emerald-800 underline underline-offset-4"
                >
                  Foto in neuem Tab öffnen
                </a>
              </section>
            )}
            <section aria-labelledby="vision-title" className={`min-w-0 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8 ${previewUrl ? "" : "lg:col-span-2"}`}>
              <h2 id="vision-title" className="text-2xl font-semibold tracking-tight">
                {reviewSource === "OCR" ? "OCR-Ergebnis" : "KI-Vision-Ergebnis"}
              </h2>
              {reviewSource === "OCR" && (
                <div className="mt-2 space-y-1 text-sm text-slate-600">
                  {upload?.ocr_confidence != null && (
                    <p>
                      OCR-Prüfwert: {upload.ocr_confidence} %. Er berücksichtigt die Positionen, das Kaufdatum, das Total, das Geschäft und den Summenabgleich.
                    </p>
                  )}
                  <p className="font-medium text-slate-800">
                    Automatisch erkannte Produkte: {upload?.products_found ?? 0}
                  </p>
                </div>
              )}
              {isEditing ? (
                <fieldset disabled={busy} className="mt-4 space-y-4">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="block text-sm">
                      Geschäft
                      <input
                        className={reviewInput}
                        value={vision.store ?? ""}
                        onChange={(event) => setVision({ ...vision, store: event.target.value || null })}
                      />
                    </label>
                    <label className="block text-sm">
                      Datum
                      <input
                        className={reviewInput}
                        value={vision.date ?? ""}
                        placeholder="JJJJ-MM-TT"
                        onChange={(event) => setVision({ ...vision, date: event.target.value || null })}
                      />
                    </label>
                    <label className="block text-sm">
                      Total
                      <input
                        inputMode="decimal"
                        className={reviewInput}
                        value={vision.total ?? ""}
                        onChange={(event) => setVision({ ...vision, total: event.target.value })}
                      />
                    </label>
                    <label className="block text-sm">
                      Währung
                      <select
                        className={reviewInput}
                        value={vision.currency ?? "CHF"}
                        onChange={(event) => setVision({
                          ...vision,
                          currency: event.target.value === "EUR" ? "EUR" : "CHF",
                        })}
                      >
                        <option value="CHF">CHF</option>
                        <option value="EUR">EUR</option>
                      </select>
                    </label>
                  </div>
                  {vision.items.map((item, index) => (
                    <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-end gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-[minmax(0,1fr)_5rem_8rem_auto]">
                      <label className="col-span-2 text-sm sm:col-span-1">
                        Produkt {index + 1}
                        <input
                          className={reviewInput}
                          value={item.name ?? ""}
                          onChange={(event) => {
                            const items = [...vision.items];
                            items[index] = { ...item, name: event.target.value || null };
                            setVision({ ...vision, items });
                          }}
                        />
                      </label>
                      <label className="text-sm">
                        Menge
                        <input
                          inputMode="decimal"
                          className={reviewInput}
                          value={item.quantity ?? 1}
                          onChange={(event) => {
                            const items = [...vision.items];
                            items[index] = { ...item, quantity: event.target.value };
                            setVision({ ...vision, items });
                          }}
                        />
                      </label>
                      <label className="text-sm">
                        Positionsbetrag
                        <input
                          inputMode="decimal"
                          className={reviewInput}
                          value={item.price ?? ""}
                          onChange={(event) => {
                            const items = [...vision.items];
                            items[index] = { ...item, price: event.target.value };
                            setVision({ ...vision, items });
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        aria-label={`Produkt ${index + 1} entfernen`}
                        className="col-span-2 justify-self-start rounded-lg px-1 py-2 text-sm font-semibold text-red-800 hover:bg-red-50 sm:col-span-1"
                        onClick={() => setVision({ ...vision, items: vision.items.filter((_, position) => position !== index) })}
                      >
                        Entfernen
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className={secondaryButton}
                    onClick={() => setVision({ ...vision, items: [...vision.items, { name: null, quantity: 1, price: null }] })}
                  >
                    Produkt hinzufügen
                  </button>
                </fieldset>
              ) : (
                <>
                  <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div className="min-w-0 rounded-2xl bg-slate-100 p-4">
                      <dt className="text-sm text-slate-600">Geschäft</dt>
                      <dd className="break-words font-medium">{vision.store || "—"}</dd>
                    </div>
                    <div className="min-w-0 rounded-2xl bg-slate-100 p-4">
                      <dt className="text-sm text-slate-600">Datum</dt>
                      <dd className="break-words font-medium">{vision.date || "—"}</dd>
                    </div>
                    <div className="col-span-2 rounded-2xl bg-emerald-100 p-4 text-emerald-950 sm:col-span-1">
                      <dt className="text-sm font-medium">Total</dt>
                      <dd className="mt-1 break-words text-xl font-bold tabular-nums">{formatAmount(vision.total, vision.currency)}</dd>
                    </div>
                  </dl>

                  <h3 className="mb-3 mt-6 font-semibold">Erkannte Produkte</h3>
                  {vision.items.length > 0 ? (
                    <div className="overflow-x-auto rounded-2xl border border-slate-200">
                      <table className="w-full text-sm">
                        <thead className="bg-slate-100 text-slate-700">
                          <tr>
                            <th scope="col" className="px-3 py-2 text-left">Produkt</th>
                            <th scope="col" className="px-3 py-2 text-right">Menge</th>
                            <th scope="col" className="px-3 py-2 text-right">Betrag</th>
                          </tr>
                        </thead>
                        <tbody>
                          {vision.items.map((item, index) => (
                            <tr key={index} className="border-t border-slate-200 even:bg-slate-50">
                              <td className="px-3 py-2">{item.name || "Unlesbar"}</td>
                              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                                {quantities.format(parseQuantity(item.quantity))}×
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                                {formatAmount(item.price, vision.currency)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                  <p className="text-sm text-slate-600">
                    {reviewSource === "OCR" ? "Die OCR hat keine Produkte erkannt." : "Die KI hat keine Produkte erkannt."}
                  </p>
                  )}
                </>
              )}

              {comparison && comparison.difference !== 0 && (
                <aside aria-label="Abweichung beim Total" className="mt-5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
                  <p className="font-semibold">Differenz zum Belegtotal: {formatAmount(Math.abs(comparison.difference), vision.currency)}</p>
                  <p className="mt-1">
                    Die Positionen ergeben {formatAmount(comparison.subtotal, vision.currency)}. Prüfe, ob Rabatte oder weitere Positionen auf dem Beleg stehen.
                  </p>
                </aside>
              )}
              {reviewPending && (
                <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-5">
                  {!isEditing && (
                    <button
                      type="button"
                      onClick={() => setIsEditing(true)}
                      disabled={busy}
                      className={secondaryButton}
                    >
                      Ändern
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={acceptReview}
                    disabled={busy}
                    className={primaryButton}
                  >
                    {isSaving ? "Wird gespeichert …" : reviewSource === "OCR" ? "Anwenden" : "Annehmen"}
                  </button>
                </div>
              )}
              {saveError && <p role="alert" className="mt-3 text-sm text-red-800">{saveError}</p>}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
