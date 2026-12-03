from datetime import datetime

from sqlalchemy.orm import DeclarativeBase
from sqlalchemy import (
    Column,
    Integer,
    String,
    Float,
    ForeignKey,
    Text,
    DateTime,
    Boolean
)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id = Column(
        Integer,
        primary_key=True
    )

    email = Column(
        String,
        unique=True,
        nullable=False
    )

    password = Column(
        String,
        nullable=False
    )

    role = Column(
        String,
        default="user"
    )

    created_at = Column(
        DateTime,
        default=datetime.utcnow
    )


class Receipt(Base):
    __tablename__ = "receipts"

    id = Column(
        Integer,
        primary_key=True
    )

    user_id = Column(
        Integer,
        nullable=False
    )

    store = Column(
        String
    )

    store_address = Column(
        String
    )

    store_city = Column(
        String
    )

    purchase_date = Column(
        String
    )

    purchase_time = Column(
        String
    )

    subtotal = Column(
        Float
    )

    tax = Column(
        Float
    )

    total = Column(
        Float
    )

    payment_method = Column(
        String
    )

    currency = Column(
        String,
        default="CHF"
    )

    image_path = Column(
        String
    )

    raw_ocr_text = Column(
        Text
    )

    ai_json = Column(
        Text
    )

    confidence_score = Column(
        Float
    )

    # NEU

    ocr_confidence = Column(
        Float,
        default=0
    )

    use_ai = Column(
        Boolean,
        default=False
    )

    ai_processed = Column(
        Boolean,
        default=False
    )

    processing_method = Column(
        String,
        default="OCR"
    )

    created_at = Column(
        DateTime,
        default=datetime.utcnow
    )


class ReceiptItem(Base):
    __tablename__ = "receipt_items"

    id = Column(
        Integer,
        primary_key=True
    )

    receipt_id = Column(
        Integer,
        ForeignKey("receipts.id")
    )

    user_id = Column(
        Integer
    )

    product_name = Column(
        String
    )

    normalized_name = Column(
        String
    )

    quantity = Column(
        Float
    )

    unit = Column(
        String
    )

    unit_price = Column(
        Float
    )

    total_price = Column(
        Float
    )

    category = Column(
        String
    )

    brand = Column(
        String
    )

    confidence_score = Column(
        Float
    )

    created_at = Column(
        DateTime,
        default=datetime.utcnow
    )