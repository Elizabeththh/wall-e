FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.js ./
COPY public ./public
COPY src ./src
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production \
    TZ=Asia/Shanghai \
    HOST=0.0.0.0 \
    PORT=3000
RUN apk add --no-cache tzdata
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY scripts/init.js ./scripts/init.js
COPY sql ./sql
COPY --from=builder /app/dist ./dist
EXPOSE 3000
CMD ["sh", "-c", "node scripts/init.js && node server/index.js"]
