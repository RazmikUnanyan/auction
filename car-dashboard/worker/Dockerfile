# The Facebook bot (worker) for a server. Build from car-dashboard/:
#   docker compose -f deploy/worker/docker-compose.yml up -d --build
# The image tag must match the playwright package version (package.json).
FROM mcr.microsoft.com/playwright:v1.65.1-noble

WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
# Dev dependencies too: the worker runs TypeScript through tsx. `npm install`
# (not `npm ci`): the lock file is written on Windows and lacks some Linux-only
# optional packages; versions still come from package-lock.json.
RUN npm install --include=dev --ignore-scripts --no-audit --no-fund \
    && npx prisma generate \
    && npm cache clean --force

COPY tsconfig.json ./
COPY lib ./lib
COPY worker ./worker
RUN mkdir -p worker/.shots && chown -R pwuser:pwuser /app/worker/.shots

USER pwuser
ENV NODE_ENV=production \
    WORKER_LIVE_HOST=0.0.0.0 \
    WORKER_LIVE_PORT=3101 \
    WORKER_HEADLESS=false \
    WORKER_REQUIRE_PROXY=true
EXPOSE 3101

# A normal headed Chromium on a virtual display (Xvfb): the same browser as on
# a desktop; the user sees it in the app's live view panel.
CMD ["xvfb-run", "-a", "--server-args=-screen 0 1920x1080x24", "npx", "tsx", "worker/index.ts"]

HEALTHCHECK --interval=60s --timeout=10s --start-period=60s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:3101/health').then(r=>r.json()).then(h=>process.exit((h.busy?h.loopAgeSec<1500:h.loopAgeSec<300)?0:1)).catch(()=>process.exit(1))"
