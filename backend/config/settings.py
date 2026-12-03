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

    OPENAI_API_KEY = os.getenv(
        "OPENAI_API_KEY"
    )

    OPENAI_ENABLED = (
        OPENAI_API_KEY is not None
    )


settings = Settings()