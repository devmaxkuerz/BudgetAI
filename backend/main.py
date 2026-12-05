from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from config.settings import settings
from users.routes import router as users_router
from receipts.routes import router as receipts_router

from database.models import Base
from database.connection import engine

app = FastAPI()

if settings.CORS_ORIGINS:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

app.include_router(users_router)
app.include_router(receipts_router)

settings.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
app.mount(
    "/uploads",
    StaticFiles(directory=settings.UPLOAD_DIR),
    name="uploads"
)

Base.metadata.create_all(bind=engine)


@app.get("/")
def root():
    return {
        "app": settings.APP_NAME,
        "status": "online"
    }


@app.get("/health")
def health():
    return {
        "status": "ok"
    }


@app.get("/config")
def get_config():
    return {
        "currency": settings.DEFAULT_CURRENCY,
        "review_mode": settings.RECEIPT_REVIEW_MODE,
        "ocr_review_threshold": settings.OCR_REVIEW_THRESHOLD,
        "ocr_confirm_at_100": settings.OCR_CONFIRM_AT_100,
    }
