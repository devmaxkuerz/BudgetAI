from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from config.settings import settings
from users.routes import router as users_router

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(users_router)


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
        "review_mode": settings.RECEIPT_REVIEW_MODE
    }
from database.models import Base
from database.connection import engine

Base.metadata.create_all(bind=engine)