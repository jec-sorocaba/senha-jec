FROM python:3.12-slim

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends libpq5 \
  && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

ENV LOCAL_BIND=0.0.0.0
ENV LOCAL_PORT=8765

EXPOSE 8765

CMD ["python", "tools/servidor_local.py"]
