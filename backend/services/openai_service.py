from openai import OpenAI
from config.settings import settings

import json
import base64


client = OpenAI(
    api_key=settings.OPENAI_API_KEY
)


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

    response = client.chat.completions.create(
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


def analyze_receipt_image(image_path):

    with open(
        image_path,
        "rb"
    ) as image_file:

        image_base64 = (
            base64.b64encode(
                image_file.read()
            )
            .decode("utf-8")
        )

    response = client.chat.completions.create(
        model="gpt-4o",
        messages=[
            {
                "role": "system",
                "content": """
Du analysierst Kassenzettel.

Antworte ausschließlich als JSON.

Format:

{
  "store": "",
  "purchase_date": "",
  "purchase_time": "",
  "total": 0,
  "products": []
}
"""
            },
            {
                "role": "user",
                "content": [
                    {
                        "type": "text",
                        "text": (
                            "Analysiere diesen "
                            "Kassenzettel."
                        )
                    },
                    {
                        "type": "image_url",
                        "image_url": {
                            "url":
                            f"data:image/jpeg;base64,{image_base64}"
                        }
                    }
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

    print(
        "VISION RESULT:"
    )

    print(
        result
    )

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