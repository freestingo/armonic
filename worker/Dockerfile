# The worker for the laptops. The image that gets tested is the image that ships.
FROM ghcr.io/astral-sh/uv:0.13.15@sha256:9e1afff0fa28872489c48436636abdb8b81f1a7cb4ad2052e73cb28b834f0027 AS uv

FROM python:3.12.16-slim-trixie@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76 AS packages
WORKDIR /worker
# `cpu`, or `nvidia` for laptops with a graphics card, which takes several gigabytes more.
ARG PYTORCH=cpu
# They only exist during this step, so that the image itself can begin with these packages. A copy
# of them would need too much space on GitHub's machines.
RUN --mount=from=uv,source=/uv,target=/usr/local/bin/uv \
  --mount=source=pyproject.toml,target=pyproject.toml \
  --mount=source=uv.lock,target=uv.lock \
  uv sync --locked --no-dev --extra $PYTORCH --compile-bytecode --no-python-downloads --no-cache

# Only for `pnpm check:worker`. Nothing of this ships.
FROM packages AS checks
COPY --from=uv /uv /usr/local/bin/uv
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --extra cpu --no-python-downloads --no-cache
COPY . .
RUN uv run --no-sync ruff check && uv run --no-sync ruff format --check
RUN uv run --no-sync ty check --error-on-warning
RUN uv run --no-sync pytest

FROM packages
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
# Only says that the program has started. After an update, the updater waits for that. With a
# graphics card, the program tries that one first, which can take minutes from a slow disk.
HEALTHCHECK --interval=1m --timeout=5s --start-period=5m --start-interval=1s \
  CMD ["test", "-e", "/tmp/started"]
CMD ["python", "-m", "armonic_worker"]
