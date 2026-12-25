# The image that gets tested is the image that ships.
FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS build
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN npm install --global "$(node -p 'require("./package.json").packageManager')" \
  && pnpm install --frozen-lockfile
COPY . .
# A failed pre-render only logs an error, so check that the page is really there.
RUN pnpm build && test -s .output/public/_shell.html

FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e
WORKDIR /app
# Nitro puts everything the server needs into this folder.
COPY --from=build /app/.output ./.output
ARG APP_VERSION=development
ENV NODE_ENV=production APP_VERSION=$APP_VERSION DATA_FOLDER=/data
RUN install --directory --owner node /data
LABEL org.opencontainers.image.source="https://github.com/freestingo/armonic" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.revision=$APP_VERSION
# A layer of its own gives every version a date of its own, even if nothing else has changed.
# The servers only install a version that is newer than theirs.
RUN date > built
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --start-interval=1s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", ".output/server/index.mjs"]
