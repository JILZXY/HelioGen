# Etapa 1: compilación del frontend React + Vite + TypeScript
FROM node:22 AS frontend-builder

WORKDIR /frontend

COPY frontend/package*.json ./
RUN npm ci

COPY frontend/ ./
RUN npm run build

# Etapa 2: runtime Python 3.12 con API FastAPI y frontend compilado
FROM python:3.12-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY heliogen/ ./heliogen/
COPY data/ ./data/
COPY --from=frontend-builder /frontend/dist ./frontend/dist

EXPOSE 8000

CMD ["uvicorn", "heliogen.app:app", "--host", "0.0.0.0", "--port", "8000"]
