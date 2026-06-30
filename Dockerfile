FROM python:3.12-slim

WORKDIR /app

# Install dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy application files
COPY app.py .
COPY templates/ templates/
COPY static/ static/

# Create data directory for SQLite volume and uploads
RUN mkdir -p /data /data/uploads

EXPOSE 9005

ENV FLASK_APP=app.py
ENV DATABASE_PATH=/data/recipes.db
ENV UPLOAD_FOLDER=/data/uploads

CMD ["gunicorn", "--bind", "0.0.0.0:5000", "--workers", "2", "--timeout", "60", "app:app"]
