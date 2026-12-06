FROM node:22-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund --fetch-retries=5 --fetch-timeout=120000 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY . .
ARG GRADEFLOW_CLOUD_RUN_QA_PROJECT_ID
ARG NEXT_PUBLIC_STAGING_FIREBASE_PROJECT_ID
ARG NEXT_PUBLIC_STAGING_FIREBASE_API_KEY
ARG NEXT_PUBLIC_STAGING_FIREBASE_AUTH_DOMAIN
ARG NEXT_PUBLIC_STAGING_FIREBASE_APP_ID
ARG NEXT_PUBLIC_STUDENT_PORTAL_ENABLED=false
ARG NEXT_PUBLIC_STUDENT_PORTAL_ADMIN_ENABLED=false
ARG GROUPED_WORK_ARCHIVE_ENABLED=false
ARG ZIPGRADE_STAGING_WRITE_ENABLED=false
ENV GRADEFLOW_HOST=cloud-run NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=8080 HOSTNAME=0.0.0.0 GRADEFLOW_HOST=cloud-run
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 8080
CMD ["node", "server.js"]
