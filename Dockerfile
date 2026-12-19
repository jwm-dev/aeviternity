FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS deps
WORKDIR /build
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
WORKDIR /srv
ENV NODE_ENV=production
COPY --from=deps /build/node_modules ./node_modules
COPY app ./app
USER 65532:65532
EXPOSE 8080
CMD ["node", "app/server.js"]
