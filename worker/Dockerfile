# The worker for the laptop. The image that gets tested is the image that ships.
FROM python:3.12.16-slim-trixie@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76 AS packages
COPY --from=ghcr.io/astral-sh/uv:0.13.15@sha256:9e1afff0fa28872489c48436636abdb8b81f1a7cb4ad2052e73cb28b834f0027 /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /worker
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-cache

# Only for `pnpm check:worker`. Nothing of this ships.
FROM packages AS checks
RUN uv sync --locked --no-cache
COPY . .
RUN uv run --no-sync ruff check && uv run --no-sync ruff format --check
RUN uv run --no-sync ty check --error-on-warning
RUN uv run --no-sync pytest

FROM python:3.12.16-slim-trixie@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76
WORKDIR /worker
COPY --from=packages /worker/.venv ./.venv
COPY armonic_worker ./armonic_worker
ARG APP_VERSION=development
# PyTorch wants to know the user's name and home, also if the container runs as another user.
ENV PATH=/worker/.venv/bin:$PATH \
    PYTHONDONTWRITEBYTECODE=1 \
    MODELS_FOLDER=/models \
    USER=worker \
    HOME=/tmp
# It comes after APP_VERSION, so every version gets a layer and a date of its own here, even if
# nothing else has changed. Laptops only install a version that is newer than theirs.
RUN install --directory --owner 1000 /models
LABEL org.opencontainers.image.source="https://github.com/freestingo/armonic" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.revision=$APP_VERSION
USER 1000
# Only says that the program has started. After an update, the updater waits for that.
HEALTHCHECK --interval=1m --timeout=5s --start-period=30s --start-interval=1s \
  CMD ["test", "-e", "/tmp/started"]
CMD ["python", "-m", "armonic_worker"]
