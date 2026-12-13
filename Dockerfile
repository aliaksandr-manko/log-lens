FROM node:22-bookworm-slim
WORKDIR /app

COPY package.json package-lock.json ./
COPY server/package.json server/package.json
COPY client/package.json client/package.json
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3001
ENV DATABASE_PATH=/data/loglens.sqlite
EXPOSE 3001
CMD ["node", "server/dist/index.js"]
