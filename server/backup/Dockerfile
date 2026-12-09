FROM node:24-alpine
WORKDIR /app
COPY --chown=node:node server.mjs ./
RUN mkdir /data && chown node:node /data
USER node
ENV HOST=0.0.0.0 PORT=8788 BACKUP_DATA_DIR=/data
EXPOSE 8788
CMD ["node", "server.mjs"]
