# Ambiente de homologação: Node 22 + Python 3.12 + Tesseract + OpenSSL, para rodar TODOS os testes
# (backend e leitor de PDF) sem instalar nada no Windows. Usado pelo homologar.ps1.
FROM node:22-bookworm-slim AS node

FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-por openssl \
    && rm -rf /var/lib/apt/lists/*
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm
COPY pdf-worker/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt
WORKDIR /projeto
