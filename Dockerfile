FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS deps
WORKDIR /build
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM alpine:3.25.1@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e
RUN apk upgrade --no-cache busybox busybox-binsh ssl_client && apk add --no-cache libstdc++
COPY --from=deps /usr/local/bin/node /usr/local/bin/node
WORKDIR /srv
ENV NODE_ENV=production
COPY --from=deps /build/node_modules ./node_modules
COPY app ./app
USER 65532:65532
EXPOSE 8080
CMD ["node", "app/server.js"]

