FROM node:22-alpine
WORKDIR /app
RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/server/package.json apps/server/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter server...

COPY packages/shared packages/shared
COPY apps/server apps/server

EXPOSE 3000
CMD ["pnpm", "--filter", "server", "start"]
