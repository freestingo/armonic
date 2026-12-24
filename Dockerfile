# The image that gets tested is the image that ships.
FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS build
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN npm install --global "$(node -p 'require("./package.json").packageManager')" \
  && pnpm install --frozen-lockfile
COPY . .
# After the build, only the packages the server needs at runtime stay.
RUN pnpm build && CI=true pnpm prune --prod

FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e
WORKDIR /app
COPY package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
ARG APP_VERSION=development
ENV NODE_ENV=production APP_VERSION=$APP_VERSION
LABEL org.opencontainers.image.source="https://github.com/freestingo/armonic" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.revision=$APP_VERSION
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --start-interval=1s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "node_modules/srvx/bin/srvx.mjs", "--prod", "--port", "3000", "-s", "../client", "dist/server/server.js"]
