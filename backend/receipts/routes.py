from fastapi import (
    APIRouter,
    UploadFile,
    File,
    Form
)

from PIL import Image

import pytesseract
import re
import os

from datetime import datetime

from database.connection import SessionLocal
from database.models import Receipt, ReceiptItem

from services.openai_service import classify_product

router = APIRouter()

UPLOAD_FOLDER = "uploads"

pytesseract.pytesseract.tesseract_cmd = (
    r"C:\Program Files\Tesseract-OCR\tesseract.exe"
)


@router.post("/receipts/upload")
async def upload_receipt(
    file: UploadFile = File(...),
    use_ai: bool = Form(False)
):
    db = SessionLocal()

    timestamp = datetime.now().strftime(
        "%Y%m%d_%H%M%S"
    )

    filename = f"{timestamp}_{file.filename}"

    image_path = os.path.join(
        UPLOAD_FOLDER,
        filename
    )

    with open(image_path, "wb") as buffer:
        buffer.write(
            await file.read()
        )

    image = Image.open(image_path)

    text = pytesseract.image_to_string(
        image,
        lang="deu"
    )

    print("=" * 50)
    print("OCR TEXT")
    print(text)
    print("=" * 50)

    ocr_confidence = 0

    if text.strip():

        valid_lines = 0

        for line in text.split("\n"):

            line = line.strip()

            if len(line) >= 5:
                valid_lines += 1

        ocr_confidence = min(
             100,
                valid_lines * 5
        )

    print("=" * 50)
    print("OCR CONFIDENCE")
    print(ocr_confidence)
    print("=" * 50)

    lines = text.split("\n")

    cleaned_lines = []

    for line in lines:

        line = line.strip()

        if line:
            cleaned_lines.append(line)

    store = None
    total = None
    purchase_date = None
    purchase_time = None
    payment_method = None

    items = []
    needs_review = False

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

        if (
            "Total CHF" in line
            and total is None
        ):

            match = re.search(
                r"CHF([0-9]+\.[0-9]+)",
                line
            )

            if match:
                total = float(
                    match.group(1)
                )

        date_match = re.search(
            r"(\d{2}\.\d{2}\.\d{4})",
            line
        )

        if (
            date_match
            and purchase_date is None
        ):
            purchase_date = (
                date_match.group(1)
            )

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

        if (
            "CHF" in line
            and "Total" not in line
            and "Tax" not in line
            and "TVA" not in line
            and "Subtotal" not in line
            and "finance" not in line.lower()
        ):
            items.append(line)

    print("=" * 50)
    print("ITEMS")
    print(items)
    print("=" * 50)

    parsed_items = []

    for item in items:

        match = re.search(
            r"(.+?)\s+\d+\s+CHF([0-9]+\.[0-9]+)",
            item
        )

        if match:

            parsed_items.append(
                {
                    "name": (
                        match.group(1)
                        .strip()
                    ),
                    "price": float(
                        match.group(2)
                    )
                }
            )

    print("=" * 50)
    print("PARSED ITEMS")
    print(parsed_items)
    print("=" * 50)

    if len(parsed_items) == 0:

        needs_review = True

        print("=" * 50)
        print("REVIEW REQUIRED")
        print("=" * 50)

    receipt = Receipt(
        user_id=1,
        store=store,
        purchase_date=purchase_date,
        purchase_time=purchase_time,
        payment_method=payment_method,
        image_path=image_path,
        raw_ocr_text=text,
        total=total,
        ocr_confidence=ocr_confidence,
        use_ai=use_ai,
        ai_processed=False,
        processing_method="OCR"
    )

    db.add(receipt)

    db.commit()

    db.refresh(receipt)

    receipt_id = receipt.id

    for product in parsed_items:

        normalized_name = (
            product["name"]
        )

        brand = None
        category = None

        if use_ai:

            try:

                ai_result = classify_product(
                    product["name"]
                )

                print("=" * 50)
                print("AI RESULT")
                print(ai_result)
                print("=" * 50)

                normalized_name = (
                    ai_result.get(
                        "normalized_name",
                        product["name"]
                    )
                )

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

            except Exception as error:

                print("OPENAI FEHLER")
                print(error)

        receipt_item = ReceiptItem(
            receipt_id=receipt_id,
            user_id=1,
            product_name=product["name"],
            normalized_name=normalized_name,
            quantity=1,
            total_price=product["price"],
            brand=brand,
            category=category
        )

        db.add(receipt_item)

    if use_ai:

        receipt.ai_processed = True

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


@router.get("/receipts")
def get_receipts():

    db = SessionLocal()

    receipts = db.query(
        Receipt
    ).all()

    result = []

    for receipt in receipts:

        products = db.query(
            ReceiptItem
        ).filter(
            ReceiptItem.receipt_id == receipt.id
        ).all()

        product_list = []

        for product in products:

            product_list.append(
                {
                    "name": product.normalized_name,
                    "price": product.total_price,
                    "brand": product.brand,
                    "category": product.category
                }
            )

        result.append(
            {
                "id": receipt.id,
                "user_id": receipt.user_id,
                "store": receipt.store,
                "purchase_date": receipt.purchase_date,
                "purchase_time": receipt.purchase_time,
                "payment_method": receipt.payment_method,
                "total": receipt.total,
                "image_path": receipt.image_path,
                "ocr_confidence": receipt.ocr_confidence,
                "use_ai": receipt.use_ai,
                "ai_processed": receipt.ai_processed,
                "processing_method": receipt.processing_method,
                "products": product_list
            }
        )

    db.close()

    return result