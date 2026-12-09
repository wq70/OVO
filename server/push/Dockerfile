FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY api-relay.mjs background.mjs reply-tools.mjs notification-policy.js public-background.mjs server.mjs setup.mjs start.mjs location.mjs spotify-relay.mjs ./
ENV HOST=0.0.0.0 PORT=8787 PUSH_DATA_FILE=/data/subscriptions.json OVO_BACKGROUND_JOBS_FILE=/data/background-jobs.enc OVO_PUBLIC_SESSIONS_FILE=/data/public-sessions.enc OVO_PUBLIC_JOBS_FILE=/data/public-jobs.enc
EXPOSE 8787
CMD ["node", "start.mjs"]
