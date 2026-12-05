import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()


class Settings:
    APP_NAME = "BudgetAI"
    DATA_DIR = Path(os.getenv("BUDGETAI_DATA_DIR") or ".")
    UPLOAD_DIR = DATA_DIR / "uploads"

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
    CORS_ORIGINS = [
        origin.strip() for origin in os.getenv("BUDGETAI_CORS_ORIGINS", "*").split(",")
        if origin.strip()
    ]

    OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "").strip() or None
    OPENAI_ENABLED = OPENAI_API_KEY is not None


settings = Settings()
