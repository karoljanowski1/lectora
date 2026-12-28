# Obraz backendu dla Cloud Run (budowany przez Cloud Build przy `make deploy-api`).
# node:24 ma npm 11; npm 10 wywala się na drzewie zależności tego projektu.

FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY nest-cli.json tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:24-slim
# ffmpeg dzieli nagrania dłuższe niż 20 minut na części dla Speech-to-Text (decyzja 028).
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
# Cloud Run ustawia PORT (8080), main.ts go czyta.
CMD ["node", "dist/main.js"]
