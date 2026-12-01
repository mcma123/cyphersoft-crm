FROM node:22-bookworm-slim AS deps

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-bookworm-slim AS build

WORKDIR /app
ENV NODE_ENV=production

COPY --from=deps /app/node_modules ./node_modules
COPY . .

ARG VITE_CONVEX_URL
ARG VITE_CONVEX_SITE_URL
ARG CONVEX_CLOUD_ORIGIN
ARG CONVEX_SITE_ORIGIN
ARG NEXT_PUBLIC_DEPLOYMENT_URL

ENV VITE_CONVEX_URL=${VITE_CONVEX_URL}
ENV VITE_CONVEX_SITE_URL=${VITE_CONVEX_SITE_URL}
ENV CONVEX_CLOUD_ORIGIN=${CONVEX_CLOUD_ORIGIN}
ENV CONVEX_SITE_ORIGIN=${CONVEX_SITE_ORIGIN}
ENV NEXT_PUBLIC_DEPLOYMENT_URL=${NEXT_PUBLIC_DEPLOYMENT_URL}

RUN npm run build

FROM node:22-bookworm-slim AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/.output ./.output

EXPOSE 3000

CMD ["npm", "run", "start"]
