from fastapi import (
    APIRouter,
    UploadFile,
    File,
    Form,
    HTTPException,
)

from PIL import Image, ImageOps, UnidentifiedImageError

try:
    from pillow_heif import register_heif_opener
except ModuleNotFoundError as error:
    if error.name != "pillow_heif":
        raise
else:
    register_heif_opener()

import pytesseract
import logging
import re
import os

import json
import shutil
from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, Field, FiniteFloat
from sqlalchemy import func, text as sql_text

from database.connection import SessionLocal
from database.models import Receipt, ReceiptItem
from config.settings import settings

from services.openai_service import (
    classify_product,
    analyze_receipt_image,
    receipt_detail_crop,
)

router = APIRouter()
logger = logging.getLogger("uvicorn.error")

UPLOAD_FOLDER = "uploads"
DRAFT_FOLDER = settings.DATA_DIR / ".receipt-drafts"

RECEIPT_AMOUNT = re.compile(
    r"(?<![\w.,])(?P<leading>[-+−–])?\s*"
    r"(?:(?:CHF|EUR|€)\s*(?P<after_currency>[-+−–])?\s*)?"
    r"(?P<value>\d+[.,](?:\d+|[-−–]))"
    r"(?:\s*(?:CHF|EUR|€))?\s*(?P<trailing>[-+−–])?(?:\s+(?:CHF|EUR|€))?$",
    re.IGNORECASE,
)
TOTAL_LABEL = re.compile(
    r"^(?:gesamt(?:total|betrag)?|total(?:betrag)?|summe|zahlbetrag|zu bezahlen)"
    r"(?:\s*\(?inkl\.?\s+(?:mwst|tva)\)?)?\s*:?$",
    re.IGNORECASE,
)
NON_ITEM_LABEL = re.compile(
    r"^(?:subtotal|zwischentotal|tax|tva|mwst|bar|bargeld|rückgeld|"
    r"gegeben|kartenzahlung|karte|post\s*finance|visa|mastercard|twint|"
    r"total|rabatt\s+total|sie haben gespart|sie sparen)\b",
    re.IGNORECASE,
)
ADJUSTMENT_LABEL = re.compile(r"pfand|leergut|depot|rabatt|gutschrift|rückgabe|coupon", re.IGNORECASE)
QUANTITY_PREFIX = re.compile(r"^(\d+(?:[.,]\d+)?)\s*[x×]\s*(\S.*)$", re.IGNORECASE)
QUANTITY_SUFFIX = re.compile(r"^(.+?)\s+(\d+(?:[.,]\d+)?)\s*[x×]$", re.IGNORECASE)
QUANTITY_AFTER_NAME = re.compile(r"^(.+?)\s+[x×]\s*(\d+(?:[.,]\d+)?)$", re.IGNORECASE)
UNIT_PRICE_SUFFIX = re.compile(r"^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(?:à|@)$", re.IGNORECASE)
PRINTED_QUANTITY_ROW = re.compile(
    r"^(?P<name>.+?)\s+(?P<unit>\d+[.,]\d{2})\d?\s*(?:€|EUR|CHF)\s*"
    r"(?:e?[x×]{1,2})\s*(?P<quantity>\d+)\s+"
    r"(?P<total>\d+[.,]\d{2})\s*(?:[*%+]*\s*[A-Z]{1,2})?$",
    re.IGNORECASE,
)
CROPPED_ITEM_AMOUNT = re.compile(
    r"(?<![\w.,])(?P<price>[-−]?\d+[.,]\d{2})\s*[\d*%+]*\s*[A-Z]{1,2}\s*\|?$",
    re.IGNORECASE,
)
CROPPED_TOTAL = re.compile(
    r"^summe\b(?:[^\d]*?(?P<total>\d+[.,]\d{2})|\s*€\s*(?P<cents>\d{3,}))\s*$",
    re.IGNORECASE,
)
CURRENCY_MARKER = re.compile(r"(?<![A-Z])(?:CHF|EUR)(?![A-Z])|€", re.IGNORECASE)


def receipt_currency(text):
    currencies = {"EUR" if match[0] == "€" else match[0].upper()
                  for match in CURRENCY_MARKER.finditer(text)}
    return next(iter(currencies)) if len(currencies) == 1 else None


def parse_receipt_amount(match: re.Match[str]) -> float:
    value = match["value"].replace(",", ".")
    if value[-1] in "-−–":
        value = value[:-1] + "00"
    signs = (match["leading"], match["after_currency"], match["trailing"])
    return -float(value) if any(sign in ("-", "−", "–") for sign in signs) else float(value)


def parse_receipt_item(label: str, amount: float, currency_before_amount: bool):
    unit_price = UNIT_PRICE_SUFFIX.fullmatch(label)
    if unit_price:
        quantity = Decimal(unit_price[2].replace(",", "."))
        if quantity > 0:
            total = (Decimal(str(amount)) * quantity).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            return {"name": unit_price[1], "quantity": float(quantity), "price": float(total)}

    # A printed line total takes precedence over a preceding unit price.
    before_total = label.rstrip(" =")
    preceding_price = RECEIPT_AMOUNT.search(before_total)
    quantity_label = before_total[:preceding_price.start()].strip() if preceding_price else label
    suffix = QUANTITY_SUFFIX.fullmatch(quantity_label)
    after_name = QUANTITY_AFTER_NAME.fullmatch(label) or QUANTITY_AFTER_NAME.fullmatch(quantity_label)
    prefix = QUANTITY_PREFIX.fullmatch(label)
    legacy = re.fullmatch(r"(.+?)\s+(\d+)", label) if currency_before_amount else None
    if suffix or after_name or prefix or legacy:
        name, raw_quantity = prefix.group(2, 1) if prefix else (suffix or after_name or legacy).group(1, 2)
        quantity = Decimal(raw_quantity.replace(",", "."))
        if quantity > 0:
            if suffix and not preceding_price and not currency_before_amount and re.search(r"\s[x×]$", label, re.IGNORECASE):
                amount = float((Decimal(str(amount)) * quantity).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
            return {"name": name, "quantity": float(quantity), "price": amount}

    if amount < 0 or currency_before_amount or ADJUSTMENT_LABEL.search(label):
        return {"name": label, "quantity": 1, "price": amount}
    return None


def printed_quantity(row):
    unit = Decimal(row["unit"].replace(",", "."))
    quantity = int(row["quantity"])
    total = Decimal(row["total"].replace(",", "."))
    return (quantity, total) if quantity > 1 and unit * quantity == total else None


def balanced_detail_items(detail_text):
    items = []
    for line in detail_text.splitlines():
        line = line.strip()
        total = CROPPED_TOTAL.fullmatch(line)
        if total:
            printed_total = (
                Decimal(total["total"].replace(",", "."))
                if total["total"] else Decimal(total["cents"]) / 100
            )
            if any(quantity > 1 for _, quantity, _ in items) and (
                sum(price for _, _, price in items) == printed_total
            ):
                return [{"name": name, "quantity": quantity, "price": float(price)}
                        for name, quantity, price in items]
            break

        row = PRINTED_QUANTITY_ROW.fullmatch(line)
        if row:
            checked = printed_quantity(row)
            if checked is None:
                return None
            quantity, price = checked
            items.append((row["name"], quantity, price))
        elif amount := CROPPED_ITEM_AMOUNT.search(line):
            name = line[:amount.start()].strip()
            if name and not NON_ITEM_LABEL.match(name):
                price = Decimal(amount["price"].replace("−", "-").replace(",", "."))
                items.append((name, 1, price))
    return None


def resize_receipt_detail(detail, sampling):
    scale = min(3, 1600 / detail.width, 1800 / detail.height)
    return detail.resize((round(detail.width * scale), round(detail.height * scale)), sampling)


def read_receipt_detail(detail):
    best = ""
    for sampling in (Image.Resampling.BILINEAR, Image.Resampling.LANCZOS):
        with resize_receipt_detail(detail, sampling) as enlarged:
            try:
                candidate = pytesseract.image_to_string(
                    enlarged, lang="deu", config="--psm 6", timeout=5,
                )
            except (pytesseract.TesseractError, pytesseract.TesseractNotFoundError, RuntimeError):
                break
        if balanced_detail_items(candidate) is not None:
            return candidate
        if len(candidate) > len(best):
            best = candidate
    return best


def merge_vision_quantities(result, ocr_text, detail_text=""):
    detail_items = balanced_detail_items(detail_text)
    if detail_items is not None:
        result["items"] = detail_items
        result["total"] = round(sum(item["price"] for item in detail_items), 2)
        result["currency"] = receipt_currency(detail_text) or result.get("currency")
        return result

    def name_key(name):
        return tuple(re.findall(r"[^\W_]+", name.casefold()))

    ocr_quantities = {}
    previous_label = ""
    for line in (ocr_text or "").splitlines():
        line = line.strip()
        if not line:
            continue
        amount = RECEIPT_AMOUNT.search(line)
        label = line[:amount.start()].strip() if amount else line
        standalone = re.fullmatch(r"[x×]\s*(\d+(?:[.,]\d+)?)", label, re.IGNORECASE)
        if standalone and previous_label:
            label = f"{previous_label} x {standalone[1]}"
        if not label or TOTAL_LABEL.match(label) or NON_ITEM_LABEL.match(label):
            previous_label = ""
            continue
        item = parse_receipt_item(label, 0, False)
        if item and item["quantity"] > 1:
            key = name_key(item["name"])
            ocr_quantities.setdefault(key, []).append(item["quantity"])
        previous_label = label if amount and not item and not standalone else ""

    items = result.get("items") or []
    confirmed = set()
    for line in detail_text.splitlines():
        row = PRINTED_QUANTITY_ROW.fullmatch(line.strip())
        if row is None:
            continue
        checked = printed_quantity(row)
        if checked is None:
            continue
        quantity, total = checked
        unit = total / quantity
        words = set(name_key(row["name"]))
        candidates = [
            item for item in items
            if isinstance(item.get("price"), (int, float))
            and Decimal(str(item["price"])) == total
            and words.intersection(name_key(item.get("name") or ""))
        ]
        if len(candidates) == 1:
            candidates[0]["quantity"] = quantity
            confirmed.add(id(candidates[0]))
        elif not candidates:
            singles = [
                item for item in items
                if item.get("quantity") in (None, 1, "1")
                and isinstance(item.get("price"), (int, float))
                and Decimal(str(item["price"])) == unit
                and words.intersection(name_key(item.get("name") or ""))
            ]
            if len(singles) == quantity:
                first, *duplicates = singles
                first["quantity"] = quantity
                first["price"] = float(total)
                confirmed.add(id(first))
                duplicates = {id(item) for item in duplicates}
                items[:] = [item for item in items if id(item) not in duplicates]

    name_counts = {}
    for item in items:
        key = name_key(item.get("name") or "")
        name_counts[key] = name_counts.get(key, 0) + 1

    for item in items:
        name = (item.get("name") or "").strip()
        explicit = (
            QUANTITY_AFTER_NAME.fullmatch(name)
            or QUANTITY_SUFFIX.fullmatch(name)
        )
        prefix = QUANTITY_PREFIX.fullmatch(name)
        if explicit or prefix:
            product, value = explicit.group(1, 2) if explicit else prefix.group(2, 1)
            quantity = Decimal(value.replace(",", "."))
            if quantity > 0:
                item["name"] = product
                if id(item) not in confirmed:
                    item["quantity"] = float(quantity)
                continue

        key = name_key(name)
        candidates = ocr_quantities.get(key, [])
        if id(item) not in confirmed and len(candidates) == 1 and name_counts[key] == 1:
            item["quantity"] = candidates[0]

    return result


def score_receipt_ocr(items, purchase_date, total, store):
    score = 40 * bool(items) + 20 * bool(purchase_date) + 20 * (total is not None) + 10 * bool(store)
    if not items:
        return min(score, 40)
    if total is None:
        return score

    subtotal = sum(Decimal(str(item["price"])) for item in items)
    difference = (Decimal(str(total)) - subtotal).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if difference != 0:
        return min(score, settings.OCR_REVIEW_THRESHOLD - 1)

    score += 10
    return score if purchase_date else min(score, settings.OCR_REVIEW_THRESHOLD - 1)


def normalize_product_name(name):
    return " ".join(name.split()) if isinstance(name, str) and name.strip() else None


class ReviewItem(BaseModel):
    name: str | None
    price: FiniteFloat | None
    quantity: FiniteFloat = Field(default=1, gt=0)


class ReceiptReview(BaseModel):
    store: str | None
    date: str | None
    total: FiniteFloat | None
    items: list[ReviewItem]
    currency: Literal["CHF", "EUR"] | None = None
    source: Literal["OCR", "VISION"] = "VISION"

tesseract_cmd = os.getenv("TESSERACT_CMD")
if tesseract_cmd:
    pytesseract.pytesseract.tesseract_cmd = tesseract_cmd
elif os.name == "nt":
    windows_tesseract = Path(r"C:\Program Files\Tesseract-OCR\tesseract.exe")
    if windows_tesseract.is_file():
        pytesseract.pytesseract.tesseract_cmd = str(windows_tesseract)


@router.post("/receipts/upload")
def upload_receipt(
    file: UploadFile = File(...),
    use_ai: bool = Form(False)
):
    draft_id = uuid4()
    suffix = Path(file.filename or "").suffix.lower()
    if not re.fullmatch(r"\.[a-z0-9]{1,10}", suffix):
        suffix = ".img"
    filename = f"{draft_id.hex}{suffix}"

    # Keep the original file outside the public uploads directory during review.
    DRAFT_FOLDER.mkdir(parents=True, exist_ok=True)
    draft_image = DRAFT_FOLDER / filename
    converted_image = None
    try:
        with draft_image.open("wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
        try:
            with Image.open(draft_image) as original:
                image_format = original.format
                image = ImageOps.exif_transpose(original)
        except Image.DecompressionBombError as error:
            raise HTTPException(413, "Das Foto ist zu gross. Bitte sende ein kleineres Bild.") from error
        except (UnidentifiedImageError, OSError, ValueError) as error:
            raise HTTPException(
                415,
                "Das Foto ist beschädigt oder das Format wird nicht unterstützt. "
                "Bitte versuche es mit JPEG oder PNG.",
            ) from error
        with image:
            text = pytesseract.image_to_string(image, lang="deu")
            if image_format == "HEIF":
                converted_image = DRAFT_FOLDER / f"{draft_id.hex}.jpeg"
                if converted_image == draft_image:
                    converted_image = DRAFT_FOLDER / f"{draft_id.hex}.jpg"
                with image.convert("RGB") as jpeg:
                    jpeg.save(converted_image, format="JPEG", quality=95)
        if converted_image is not None:
            draft_image.unlink()
            draft_image = converted_image
            filename = draft_image.name
    except (pytesseract.TesseractError, pytesseract.TesseractNotFoundError) as error:
        draft_image.unlink(missing_ok=True)
        raise HTTPException(503, "Die Texterkennung ist fehlgeschlagen. Bitte versuche es erneut.") from error
    except Exception:
        draft_image.unlink(missing_ok=True)
        if converted_image is not None:
            converted_image.unlink(missing_ok=True)
        raise

    cleaned_lines = [line.strip() for line in text.splitlines() if line.strip()]

    store = None
    total = None
    currency = None
    purchase_date = None
    purchase_time = None
    payment_method = None

    parsed_items = []
    for line in cleaned_lines:

        if (
            "Register:" in line
            and store is None
        ):
            store = (
                line.replace(
                    "Register:",
                    ""
                ).strip()
            )

        amount_match = RECEIPT_AMOUNT.search(line)
        if amount_match:
            label = line[:amount_match.start()].strip()
            amount = parse_receipt_amount(amount_match)
            if TOTAL_LABEL.match(label):
                if total is None:
                    total = amount
                    currency = receipt_currency(amount_match[0])
            elif total is None and label and not NON_ITEM_LABEL.match(label):
                currency_before_amount = receipt_currency(line[amount_match.start():amount_match.start("value")]) is not None
                item = parse_receipt_item(label, amount, currency_before_amount)
                if item is not None:
                    parsed_items.append(item)

        date_match = re.search(r"\b\d{1,2}\.\d{1,2}\.(?:\d{4}|\d{2})\b", line)
        if date_match and purchase_date is None:
            date_value = date_match[0]
            date_format = "%d.%m.%Y" if len(date_value.rsplit(".", 1)[1]) == 4 else "%d.%m.%y"
            try:
                purchase_date = datetime.strptime(date_value, date_format).date().isoformat()
            except ValueError:
                pass

        time_match = re.search(
            r"(\d{1,2}:\d{2})\s*(am|pm)?",
            line,
            re.IGNORECASE
        )

        if (
            time_match
            and purchase_time is None
        ):

            time_value = (
                time_match.group(1)
            )

            period = (
                time_match.group(2)
            )

            try:

                if period:

                    parsed_time = datetime.strptime(
                        f"{time_value} {period.lower()}",
                        "%I:%M %p"
                    )

                    purchase_time = (
                        parsed_time.strftime(
                            "%H:%M"
                        )
                    )

                else:
                    purchase_time = time_value

            except:
                purchase_time = time_value

        if (
            "Post finance" in line
            and payment_method is None
        ):
            payment_method = (
                "Post Finance"
            )

    if not store:
        store = next(
            (line for line in cleaned_lines[:6]
             if re.search(r"\b(?:GmbH|AG|KG|Sàrl)\b", line, re.IGNORECASE)),
            None,
        )

    ocr_confidence = score_receipt_ocr(parsed_items, purchase_date, total, store)
    detail_text = ""
    if ocr_confidence < settings.OCR_REVIEW_THRESHOLD:
        with Image.open(draft_image) as original, ImageOps.exif_transpose(original) as oriented:
            if oriented.width >= 200 and oriented.height >= oriented.width:
                with receipt_detail_crop(oriented) as detail:
                    detail_text = read_receipt_detail(detail)
        recovered = balanced_detail_items(detail_text)
        if recovered is not None:
            parsed_items = recovered
            total = round(sum(item["price"] for item in recovered), 2)
            currency = receipt_currency(detail_text) or currency
            ocr_confidence = score_receipt_ocr(parsed_items, purchase_date, total, store)

    currency = currency or receipt_currency(text) or settings.DEFAULT_CURRENCY
    needs_review = ocr_confidence < settings.OCR_REVIEW_THRESHOLD
    logger.info("OCR-Prüfwert %s, erkannte Positionen %s", ocr_confidence, len(parsed_items))

    if ocr_confidence == 100:
        use_ai = False

    confirm_ocr = ocr_confidence == 100 and settings.OCR_CONFIRM_AT_100
    if needs_review or confirm_ocr:
        metadata = {
            "filename": filename,
            "raw_ocr_text": text,
            "detail_ocr_text": detail_text,
            "currency": currency,
            "ocr_confidence": ocr_confidence,
            "purchase_time": purchase_time,
            "payment_method": payment_method,
        }
        (DRAFT_FOLDER / f"{draft_id.hex}.review.json").write_text(
            json.dumps(metadata), encoding="utf-8"
        )
        return {
            "saved": False,
            "draft_id": str(draft_id),
            "use_ai": use_ai,
            "ocr_confidence": ocr_confidence,
            "products_found": len(parsed_items),
            "needs_review": True,
            "review_reason": "low_confidence" if needs_review else "confirm_ocr",
            "ocr_preview": {
                "store": store,
                "date": purchase_date,
                "total": total,
                "currency": currency,
                "items": parsed_items,
            },
        }

    image_path = (Path(UPLOAD_FOLDER) / filename).as_posix()
    draft_image.replace(settings.UPLOAD_DIR / filename)
    db = SessionLocal()
    receipt = Receipt(
        user_id=1,
        store=store,
        purchase_date=purchase_date,
        purchase_time=purchase_time,
        payment_method=payment_method,
        image_path=image_path,
        raw_ocr_text=text,
        total=total,
        currency=currency,
        ocr_confidence=ocr_confidence,
        use_ai=use_ai,
        ai_processed=False,
        processing_method="OCR"
    )

    db.add(receipt)

    db.flush()
    receipt_id = receipt.id

    for product in parsed_items:

        normalized_name = normalize_product_name(product["name"])

        brand = None
        category = None

        if use_ai and settings.OPENAI_ENABLED:

            try:

                ai_result = classify_product(
                    product["name"]
                )

                normalized_name = normalize_product_name(ai_result.get("normalized_name")) or normalized_name

                brand = (
                    ai_result.get(
                        "brand"
                    )
                )

                category = (
                    ai_result.get(
                        "category"
                    )
                )
                receipt.ai_processed = True

            except Exception as error:

                logger.warning("KI-Klassifizierung fehlgeschlagen: %s", type(error).__name__)

        receipt_item = ReceiptItem(
            receipt_id=receipt_id,
            user_id=1,
            product_name=product["name"],
            normalized_name=normalized_name,
            quantity=product["quantity"],
            total_price=product["price"],
            brand=brand,
            category=category
        )

        db.add(receipt_item)

    if receipt.ai_processed:
        receipt.processing_method = (
            "OCR_AI"
        )

    db.commit()

    db.close()

    return {
        "saved": True,
        "receipt_id": receipt_id,
        "use_ai": use_ai,
        "ocr_confidence": ocr_confidence,
        "products_found": len(parsed_items),
        "needs_review": needs_review
    }


def load_draft(draft_id: UUID):
    metadata_path = DRAFT_FOLDER / f"{draft_id.hex}.review.json"
    try:
        return json.loads(metadata_path.read_text(encoding="utf-8"))
    except FileNotFoundError as error:
        raise HTTPException(404, "Belegentwurf nicht gefunden.") from error


@router.post("/receipts/vision")
def vision_receipt(
    receipt_id: int | None = Form(None),
    draft_id: UUID | None = Form(None),
):
    if not settings.OPENAI_ENABLED:
        return {"success": False, "error": "KI Vision benötigt einen eingerichteten OpenAI-API-Schlüssel."}

    if draft_id is not None:
        metadata = load_draft(draft_id)
        image_path = DRAFT_FOLDER / metadata["filename"]
        ocr_text = metadata.get("raw_ocr_text")
        detail_text = metadata.get("detail_ocr_text")
        currency = metadata.get("currency")
    elif receipt_id is not None:
        with SessionLocal() as db:
            receipt = db.get(Receipt, receipt_id)
            if receipt is None:
                return {"success": False, "error": "Receipt not found"}
            image_path = (
                settings.UPLOAD_DIR / Path(receipt.image_path.replace("\\", "/")).name
                if receipt.image_path else None
            )
            ocr_text = receipt.raw_ocr_text
            detail_text = None
            currency = receipt.currency
    else:
        raise HTTPException(422, "Eine Beleg- oder Entwurfs-ID ist erforderlich.")

    if not image_path:
        return {"success": False, "error": "Zu diesem Beleg ist kein Originalfoto gespeichert."}

    try:
        with Image.open(image_path) as original:
            with ImageOps.exif_transpose(original) as oriented:
                if oriented.width >= 200 and oriented.height >= oriented.width:
                    with receipt_detail_crop(oriented) as detail:
                        if detail_text is None:
                            detail_text = read_receipt_detail(detail)
                        with resize_receipt_detail(detail, Image.Resampling.LANCZOS) as enlarged:
                            result = analyze_receipt_image(image_path, detail_image=enlarged)
                else:
                    result = analyze_receipt_image(image_path)
        result = merge_vision_quantities(result, ocr_text, detail_text or "")
        if result.get("currency") not in settings.SUPPORTED_CURRENCIES:
            result["currency"] = currency or settings.DEFAULT_CURRENCY
        return {"success": True, "vision": result}
    except Exception as error:
        logger.warning("KI Vision fehlgeschlagen: %s", type(error).__name__)
        return {"success": False, "error": "KI Vision konnte den Beleg nicht analysieren."}


@router.put("/receipts/drafts/{draft_id}")
def accept_receipt(draft_id: UUID, review: ReceiptReview):
    with SessionLocal.begin() as db:
        # Serialize retries for the same draft before looking up its saved receipt.
        if db.bind.dialect.name == "sqlite":
            db.execute(sql_text("BEGIN IMMEDIATE"))
        else:
            db.execute(
                sql_text("SELECT pg_advisory_xact_lock(:draft_key)"),
                {"draft_key": int.from_bytes(draft_id.bytes[:8], "big", signed=True)},
            )

        saved = db.query(Receipt).filter(
            func.replace(Receipt.image_path, "\\", "/").startswith(
                f"{UPLOAD_FOLDER}/{draft_id.hex}.",
                autoescape=True,
            )
        ).first()
        if saved is not None:
            return {"receipt_id": saved.id}

        metadata = load_draft(draft_id)
        draft_image = DRAFT_FOLDER / metadata["filename"]
        image_path = (Path(UPLOAD_FOLDER) / metadata["filename"]).as_posix()

        receipt = Receipt(
            user_id=1,
            store=review.store,
            purchase_date=review.date,
            purchase_time=metadata["purchase_time"],
            payment_method=metadata["payment_method"],
            image_path=image_path,
            raw_ocr_text=metadata["raw_ocr_text"],
            total=review.total,
            currency=review.currency or metadata.get("currency") or settings.DEFAULT_CURRENCY,
            ocr_confidence=metadata["ocr_confidence"],
            use_ai=review.source == "VISION",
            ai_processed=review.source == "VISION",
            processing_method=review.source,
        )
        db.add(receipt)
        db.flush()
        receipt_id = receipt.id

        db.add_all([
            ReceiptItem(
                receipt_id=receipt_id,
                user_id=receipt.user_id,
                product_name=item.name,
                normalized_name=normalize_product_name(item.name),
                quantity=item.quantity,
                total_price=item.price,
            )
            for item in review.items
        ])
        db.flush()
        shutil.copyfile(draft_image, settings.UPLOAD_DIR / metadata["filename"])

    for path in (draft_image, DRAFT_FOLDER / f"{draft_id.hex}.review.json"):
        try:
            path.unlink(missing_ok=True)
        except OSError:
            # The receipt is already committed and can be returned on retry.
            pass
    return {"receipt_id": receipt_id}


@router.get("/receipts")
def get_receipts():
    with SessionLocal() as db:
        rows = (
            db.query(
                Receipt,
                ReceiptItem.id,
                ReceiptItem.normalized_name,
                ReceiptItem.quantity,
                ReceiptItem.total_price,
                ReceiptItem.brand,
                ReceiptItem.category,
            )
            .outerjoin(ReceiptItem, ReceiptItem.receipt_id == Receipt.id)
            .order_by(Receipt.id.desc(), ReceiptItem.id)
            .all()
        )

        receipts = {}
        for receipt, item_id, name, quantity, price, brand, category in rows:
            if receipt.id not in receipts:
                receipts[receipt.id] = {
                    "id": receipt.id,
                    "user_id": receipt.user_id,
                    "store": receipt.store,
                    "purchase_date": receipt.purchase_date,
                    "purchase_time": receipt.purchase_time,
                    "payment_method": receipt.payment_method,
                    "total": receipt.total,
                    "currency": receipt.currency,
                    "image_path": receipt.image_path,
                    "ocr_confidence": receipt.ocr_confidence,
                    "use_ai": receipt.use_ai,
                    "ai_processed": receipt.ai_processed,
                    "processing_method": receipt.processing_method,
                    "products": [],
                }

            if item_id is not None:
                receipts[receipt.id]["products"].append(
                    {"name": name, "quantity": quantity, "price": price, "brand": brand, "category": category}
                )

        return list(receipts.values())
