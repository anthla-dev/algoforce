# syntax=docker/dockerfile:1

# ---- build the frontend -------------------------------------------------------
FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ---- runtime: compilers + backend -----------------------------------------------
# Debian 13 (trixie) ships GCC 14, close to Codeforces' "GNU G++23 14.2".
FROM debian:trixie-slim
ARG WITH_JAVA=1
ARG WITH_PYPY=1
RUN apt-get update \
 && apt-get install -y --no-install-recommends g++ libc6-dev python3 python3-venv util-linux ca-certificates \
 && if [ "$WITH_JAVA" = "1" ]; then \
      apt-get install -y --no-install-recommends openjdk-21-jdk-headless \
      || apt-get install -y --no-install-recommends default-jdk-headless \
      || echo "no JDK available, skipping Java"; \
    fi \
 && if [ "$WITH_PYPY" = "1" ]; then apt-get install -y --no-install-recommends pypy3 || echo "pypy3 unavailable, skipping"; fi \
 && rm -rf /var/lib/apt/lists/*

# Programs you run execute as this unprivileged user, not as the server's root.
RUN useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin cfrunner

WORKDIR /app/backend
COPY backend/requirements.txt .
RUN python3 -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir -r requirements.txt
COPY backend/app ./app
COPY --from=web /web/dist /app/frontend/dist

ENV CFIDE_HOST=0.0.0.0 \
    CFIDE_DATA_DIR=/data \
    CFIDE_WORK_DIR=/tmp/cfide \
    CFIDE_FRONTEND_DIST=/app/frontend/dist \
    CFIDE_RUNNER_UID=10001
VOLUME /data
EXPOSE 8000 27121
CMD ["/opt/venv/bin/python", "-m", "app"]
