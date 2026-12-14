FROM node:24-slim
WORKDIR /usr/src/app

ENV NODE_ENV=production

# Copy only package files first
COPY package*.json ./

# Clean install of the exact lockfile versions, no devDependencies
RUN npm ci --omit=dev

# Copy source code
COPY --chown=node:node . .

# Don't run as root
USER node

# Same endpoint the frontend pings. Fails when the DB is down (503). Node 24 has fetch built in, slim has no curl
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 10000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# node directly, no nodemon in production. See docker-compose.dev.yml for live reload
CMD ["node", "server.js"]
