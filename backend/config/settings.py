import os

from dotenv import load_dotenv

load_dotenv()


class Settings:
    APP_NAME = "BudgetAI"

    DEFAULT_CURRENCY = "CHF"

    SUPPORTED_CURRENCIES = [
        "CHF",
        "EUR"
    ]

    RECEIPT_REVIEW_MODE = "ALWAYS"
    OCR_REVIEW_THRESHOLD = 80
    OCR_CONFIRM_AT_100 = os.getenv("OCR_CONFIRM_AT_100", "true").strip().lower() in {
        "true", "1", "yes", "on",
    }

    OPENAI_API_KEY = os.getenv(
        "OPENAI_API_KEY"
    )

    OPENAI_ENABLED = (
        OPENAI_API_KEY is not None
    )


settings = Settings()
