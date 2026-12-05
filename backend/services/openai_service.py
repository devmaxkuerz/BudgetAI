from openai import OpenAI
from config.settings import settings

import json
import base64
from io import BytesIO

from PIL import Image, ImageOps

client = OpenAI(api_key=settings.OPENAI_API_KEY) if settings.OPENAI_ENABLED else None


def get_client():
    if client is None:
        raise ValueError("KI Vision ist erst nach dem Einrichten eines OpenAI-API-Schlüssels verfügbar.")
    return client


def classify_product(product_name):

    prompt = f"""
Analysiere dieses Produkt:

{product_name}

Gib ausschließlich JSON zurück.

Beispiel:

{{
  "normalized_name": "MustH Kiwi Smooth 100g",
  "brand": "MustH",
  "category": "Tabak"
}}
"""

    response = get_client().chat.completions.create(
        model="gpt-4o-mini",
        messages=[
            {
                "role": "system",
                "content": (
                    "Du bist ein Produktklassifizierer. "
                    "Antworte ausschließlich mit JSON. "
                    "Verwende KEINE Markdown-Blöcke."
                )
            },
            {
                "role": "user",
                "content": prompt
            }
        ],
        temperature=0
    )

    result = response.choices[0].message.content

    result = result.replace(
        "```json",
        ""
    )

    result = result.replace(
        "```",
        ""
    )

    result = result.strip()

    return json.loads(result)


def receipt_detail_crop(image):
    width, height = image.size
    return image.crop((round(width * 0.20), round(height * 0.34),
                       round(width * 0.74), round(height * 0.50)))


def receipt_image_input(image):
    with BytesIO() as buffer:
        image.convert("RGB").save(buffer, format="JPEG", quality=95)
        encoded = base64.b64encode(buffer.getvalue()).decode("ascii")
    return {
        "type": "image_url",
        "image_url": {"detail": "high", "url": f"data:image/jpeg;base64,{encoded}"},
    }


def analyze_receipt_image(image_path, detail_image=None):
    with Image.open(image_path) as image:
        images = [receipt_image_input(ImageOps.exif_transpose(image))]
    if detail_image is not None:
        images.append({
            "type": "text",
            "text": "Der folgende Ausschnitt gehört zum selben Beleg. Nutze ihn zur Mengenprüfung.",
        })
        images.append(receipt_image_input(detail_image))

    response = get_client().chat.completions.create(
        model="gpt-4o",
        messages=[
            {
                "role": "system",
                "content": """
Du bist ein Experte für das Auslesen von Kassenzetteln.

Analysiere das Belegbild und extrahiere:

- Geschäft
- Kaufdatum
- Gesamttotal
- Währung (CHF oder EUR, null wenn nicht erkennbar)
- Alle erkannten Produkte
- Menge pro Position, zum Beispiel 2 bei "2x" oder 3 bei "Produkt x 3"
- Betrag pro Belegposition inklusive Pfand, Pfandrückgaben, Rabatten und Gutschriften

Antworte ausschließlich als JSON.

Verwende exakt diese Felder. Gib das Datum im Format YYYY-MM-DD
und Preise sowie Total als JSON-Zahlen zurück. Verwende null für
unlesbare Angaben und eine leere Liste, wenn keine Produkte
erkennbar sind. Erfinde keine Angaben.

Übernimm Abzüge als negative eigene Positionen und berechnetes Pfand
als positive Position. Beachte Minuszeichen vor und nach dem Betrag.
Übernimm auch ein negatives Gesamttotal. Zahlungszeilen und Rückgeld
sind keine Belegpositionen. Zähle bereits eingerechnete Rabatte nicht doppelt.
Gib die Menge als positive Zahl in quantity zurück. Wenn keine Menge
angegeben ist, verwende 1. In price steht der gesamte Positionsbetrag.
Multipliziere nur, wenn auf dem Beleg lediglich ein Einzelpreis steht.
Lies das Ende der Produktzeile gezielt auf Mengenangaben wie "X3",
"x 3" und "× 3". Sie können rechts neben dem Namen oder etwas
eingerückt auf der Folgezeile stehen. Übernimm das Produkt einmal:
"Brot x 3  4.50" ergibt name "Brot", quantity 3 und price 4.50.
Bei "R.BULL KIRS.O  0,99 € x 3  2,97 BW" steht links der Einzelpreis,
in der Mitte die Menge 3 und rechts der Positionsbetrag 2.97.
Bei "PFAND  0,25 € x 3  0,75 *B" ist die Menge ebenfalls 3 und price 0.75.
BW und *B sind Steuerkennzeichen.
Grössenangaben wie "100x200 cm" gehören zum Produktnamen.

{
  "store": "Beispielgeschäft",
  "date": "2026-01-15",
  "currency": "CHF",
  "total": 4.50,
  "items": [
    {
      "name": "Brot",
      "quantity": 2,
      "price": 5.00
    },
    {
      "name": "Pfandrückgabe",
      "quantity": 1,
      "price": -0.50
    }
  ]
}

Keine Erklärungen.
Keine Markdown-Blöcke.
Nur JSON.
"""
            },
            {
                "role": "user",
                "content": [
                    {
                        "type": "text",
                        "text": (
                            "Analysiere diesen Kassenzettel "
                            "und gib ausschließlich das "
                            "JSON im geforderten Format zurück."
                        )
                    },
                    *images,
                ]
            }
        ],
        temperature=0
    )

    result = (
        response
        .choices[0]
        .message
        .content
    )

    if not result:
        raise ValueError("Die KI hat keine Belegdaten zurückgegeben.")

    result = result.replace(
        "```json",
        ""
    )

    result = result.replace(
        "```",
        ""
    )

    result = result.strip()

    return json.loads(result)
