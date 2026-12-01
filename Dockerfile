# Foundry — local-first container image. Build: docker compose build   Run: docker compose up -d
# Stage 1: build the workspace (TypeScript → JS, Vite web bundle)
FROM node:22-bookworm-slim AS build
WORKDIR /app
# Behind a TLS-inspecting corporate proxy? Pass its CA as a build secret (never baked into the image):
#   docker build --secret id=extra_ca,src=/path/to/ca.crt --build-arg HTTPS_PROXY=... .
ARG HTTP_PROXY HTTPS_PROXY
# SYSTEM_PACKAGES=0 skips apt (e.g. where Debian mirrors are unreachable); media analysis is then reported as unavailable.
ARG SYSTEM_PACKAGES=1
RUN --mount=type=secret,id=extra_ca,required=false sh -c 'set -e; [ "$SYSTEM_PACKAGES" = "1" ] || exit 0; O=""; if [ -f /run/secrets/extra_ca ]; then sed -i "s#http://deb.debian.org#https://deb.debian.org#g" /etc/apt/sources.list.d/debian.sources; O="-o Acquire::https::CAInfo=/run/secrets/extra_ca"; fi; apt-get $O update && apt-get $O install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*'
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/runtime/package.json apps/runtime/
COPY apps/web/package.json apps/web/
RUN --mount=type=secret,id=extra_ca,required=false sh -c 'if [ -f /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; npm ci --no-audit --no-fund'
COPY packages packages
COPY apps apps
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

# Stage 2: runtime (no compilers). ffmpeg/ffprobe enable local media analysis.
FROM node:22-bookworm-slim
ARG HTTP_PROXY HTTPS_PROXY
# SYSTEM_PACKAGES=0 skips apt (e.g. where Debian mirrors are unreachable); media analysis is then reported as unavailable.
ARG SYSTEM_PACKAGES=1
RUN --mount=type=secret,id=extra_ca,required=false sh -c 'set -e; [ "$SYSTEM_PACKAGES" = "1" ] || exit 0; O=""; if [ -f /run/secrets/extra_ca ]; then sed -i "s#http://deb.debian.org#https://deb.debian.org#g" /etc/apt/sources.list.d/debian.sources; O="-o Acquire::https::CAInfo=/run/secrets/extra_ca"; fi; apt-get $O update && apt-get $O install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*'
RUN useradd --create-home --uid 10001 foundry && mkdir -p /data && chown foundry /data
WORKDIR /app
COPY --from=build --chown=foundry /app/package.json ./
COPY --from=build --chown=foundry /app/node_modules node_modules
COPY --from=build --chown=foundry /app/packages/shared/package.json packages/shared/package.json
COPY --from=build --chown=foundry /app/packages/shared/dist packages/shared/dist
COPY --from=build --chown=foundry /app/apps/runtime/package.json apps/runtime/package.json
COPY --from=build --chown=foundry /app/apps/runtime/dist apps/runtime/dist
COPY --from=build --chown=foundry /app/apps/web/dist apps/web/dist
USER foundry
ENV NODE_ENV=production FOUNDRY_DATA_DIR=/data FOUNDRY_HOST=0.0.0.0 FOUNDRY_PORT=4777 FOUNDRY_ALLOWED_HOSTS=localhost,127.0.0.1
EXPOSE 4777
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:4777/api/health',{headers:{host:'localhost'}}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/runtime/dist/index.js"]
