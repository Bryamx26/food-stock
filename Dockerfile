FROM node:26-slim AS build
# Outils pour compiler better-sqlite3 quand aucun binaire précompilé n'existe
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3001
COPY package*.json tsconfig.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY src ./src
EXPOSE 3001
CMD ["npx", "tsx", "src/server/index.ts"]
