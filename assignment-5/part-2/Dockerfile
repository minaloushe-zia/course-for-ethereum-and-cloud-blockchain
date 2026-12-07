FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY contracts ./contracts
COPY src ./src
COPY web ./web
RUN install -o node -g node -d /data
USER node
EXPOSE 8080
CMD ["node", "src/server.js"]
