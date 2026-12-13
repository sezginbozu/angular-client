FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:stable-alpine
COPY deploy/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist/soci-all-ize/browser /usr/share/nginx/html
ENV NGINX_ENVSUBST_FILTER="^(PORT|CHAT_API_HOSTPORT)$"
