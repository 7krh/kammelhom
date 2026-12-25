# Building runs on the machine's own processor, so an Arm image needs no slow emulation
FROM --platform=$BUILDPLATFORM node:22-alpine AS builder
WORKDIR /app

# Install workspace dependencies with clean lockfile reproducibility
COPY package.json package-lock.json ./
COPY packages/engine/package.json ./packages/engine/
COPY server/package.json ./server/
COPY client/package.json ./client/

RUN npm ci

# Copy only production source (raw assets/docs excluded via .dockerignore)
COPY packages ./packages
COPY server ./server
COPY client ./client

ARG VITE_DISCORD_CLIENT_ID=""
ENV VITE_DISCORD_CLIENT_ID=$VITE_DISCORD_CLIENT_ID
# Shown in problem reports, to know which release they are about
ARG VITE_APP_VERSION="dev"
ENV VITE_APP_VERSION=$VITE_APP_VERSION

RUN npm run build

# Only JavaScript, so the packages are the same for every processor
RUN npm ci --omit=dev

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3001

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/packages/engine/package.json ./packages/engine/package.json
COPY --from=builder /app/server/package.json ./server/package.json
COPY --from=builder /app/client/package.json ./client/package.json
COPY --from=builder /app/node_modules ./node_modules

COPY --from=builder /app/packages/engine/dist ./packages/engine/dist
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/client/dist ./client/dist
# Not used here: infra/deploy.sh takes them and the pages out of the image
COPY --from=builder /app/server/dist-lambda ./server/dist-lambda

# The same release as in the client, for the admin page
ARG VITE_APP_VERSION="dev"
ENV RELEASE=$VITE_APP_VERSION

USER node
EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3001/api/health || exit 1

CMD ["node", "server/dist/index.js"]
