FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json angular.json tsconfig*.json ./
COPY projects/ projects/
COPY src/ src/
RUN npm ci && npm run build

FROM caddy:2-alpine
COPY --from=build /app/dist/soci-all-ize/browser /srv
COPY deploy/Caddyfile /etc/caddy/Caddyfile
