# syntax=docker/dockerfile:1

# ---- Build stage ----
FROM rust:1.79-slim-bookworm@sha256:6b0f2b7e6f3f5c1f9f0f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5 AS builder

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    pkg-config \
    libssl-dev \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY Cargo.toml Cargo.lock ./
COPY src ./src

RUN cargo build --release --locked

# ---- Runtime stage ----
FROM debian:bookworm-slim@sha256:2b0f2b7e6f3f5c1f9f0f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    libssl3 \
    && rm -rf /var/lib/apt/lists/*

# Security: run as an unprivileged user (UID/GID 1001), never as root (#1808)
RUN groupadd --system --gid 1001 app \
    && useradd --system --uid 1001 --gid app --no-create-home --shell /usr/sbin/nologin app \
    && chown app:app /app

# Binary is root-owned and world-executable: the app can run it but not modify it
COPY --from=builder --chmod=0755 /app/target/release/app /usr/local/bin/app

# Numeric UID so Kubernetes `runAsNonRoot` can verify it without /etc/passwd
USER 1001:1001

EXPOSE 8080

CMD ["app"]
