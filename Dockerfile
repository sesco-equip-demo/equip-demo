FROM node:22-slim
WORKDIR /app
COPY server.js ./server/server.js
COPY app.js index.html styles.css firebase-config.js ./public/
COPY logo.b64 ./
RUN base64 -d logo.b64 > public/logo.png && rm logo.b64
COPY package.json ./
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data DEMO_SEED=1
RUN mkdir -p /data
EXPOSE 8080
CMD ["node", "--disable-warning=ExperimentalWarning", "server/server.js"]
