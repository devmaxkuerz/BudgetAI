FROM python:3.14-slim-trixie

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-deu \
    && rm -rf /var/lib/apt/lists/* \
    && tesseract --list-langs | grep -Fx deu

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY main.py ./
COPY auth/ ./auth/
COPY config/ ./config/
COPY database/ ./database/
COPY receipts/ ./receipts/
COPY services/ ./services/
COPY users/ ./users/

RUN groupadd --system --gid 10001 budgetai \
    && useradd --system --uid 10001 --gid budgetai budgetai \
    && install -d -o budgetai -g budgetai /app/data /app/data/uploads /app/data/.receipt-drafts

USER budgetai

CMD ["python", "-m", "uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--root-path", "/api", "--no-access-log"]
