# Dockerfile —— ontology-platform API 镜像
# 方案：在构建机架构上编译一次（tsc），runtime FROM 预装依赖的 deps 镜像，
# 因此多架构构建不会在 QEMU 下重跑 npm ci。
#
# DEPS_IMAGE 默认指向下面的本地 deps stage：开源用户 `docker build -f Dockerfile .`
# 或 `docker compose up --build` 一条命令即可自给自足。若构建时显式传入预装依赖镜像，
# 该 stage 不被任何 FROM 引用，BuildKit 会直接剪掉它。

ARG NODE_BASE_IMAGE=node:24.16.0-alpine
ARG DEPS_IMAGE=deps

# ---------------------------------------------------------------------------
# 依赖基座（开源 `docker compose` / `docker build -f Dockerfile` 默认使用）
# ---------------------------------------------------------------------------
FROM ${NODE_BASE_IMAGE} AS deps

ARG NPM_REGISTRY=https://registry.npmjs.org

# 运行期以 uid/gid 10001 运行；编排侧可用同一 uid 约束 securityContext。
RUN addgroup -g 10001 -S ontology \
 && adduser -S -u 10001 -G ontology ontology

RUN mkdir -p /app && chown 10001:10001 /app
WORKDIR /app

USER 10001:10001

COPY --chown=10001:10001 package.json package-lock.json ./
COPY --chown=10001:10001 apps/api/package.json ./apps/api/package.json
COPY --chown=10001:10001 apps/web/package.json ./apps/web/package.json
COPY --chown=10001:10001 packages/shared/package.json ./packages/shared/package.json
COPY --chown=10001:10001 tools/aol-validator/package.json ./tools/aol-validator/package.json
COPY --chown=10001:10001 tools/aol-db/package.json ./tools/aol-db/package.json

# `npm ci` must fail the build. Joined with `;` the exit status of the whole
# RUN becomes the status of the last command (`npm cache clean`), so a failed
# install used to exit 0 and produced an image with a missing node_modules.
RUN npm config set registry "${NPM_REGISTRY}" \
    && npm config set replace-registry-host npmjs \
    && npm ci --omit=dev --no-audit \
    && npm cache clean --force

# ---------------------------------------------------------------------------
# 编译阶段
# ---------------------------------------------------------------------------
FROM --platform=$BUILDPLATFORM ${NODE_BASE_IMAGE} AS compile

ARG NPM_REGISTRY=https://registry.npmjs.org
ARG NPM_CI_TIMEOUT_SECONDS=1500
ARG NPM_CI_ATTEMPTS=2

RUN mkdir -p /app && chown node:node /app
WORKDIR /app
USER node

COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node apps/api/package.json ./apps/api/package.json
COPY --chown=node:node apps/web/package.json ./apps/web/package.json
COPY --chown=node:node packages/shared/package.json ./packages/shared/package.json
COPY --chown=node:node tools/aol-validator/package.json ./tools/aol-validator/package.json
COPY --chown=node:node tools/aol-db/package.json ./tools/aol-db/package.json

RUN \
    npm config set registry "${NPM_REGISTRY}" \
    && npm config set replace-registry-host npmjs \
    && npm config set fetch-retries 5 \
    && export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--use-system-ca" \
    && attempt=1 \
    && until timeout "$NPM_CI_TIMEOUT_SECONDS" npm ci --no-audit ; do \
        status=$? ; \
        if [ "$attempt" -ge "$NPM_CI_ATTEMPTS" ]; then \
            exit "$status" ; \
        fi ; \
        echo "npm ci failed with exit code $status; retrying $((attempt + 1))/$NPM_CI_ATTEMPTS" ; \
        attempt=$((attempt + 1)) ; \
        npm cache clean --force || true ; \
        sleep 10 ; \
    done

COPY --chown=node:node . .

# packages/shared/dist 未入库（见 .gitignore），必须先构建它，apps/api 的 tsc 才能解析类型与运行期值。
RUN npm run build:shared && npm run build:api

# ---------------------------------------------------------------------------
# 运行阶段
# ---------------------------------------------------------------------------
FROM ${DEPS_IMAGE} AS runtime

USER 10001:10001
WORKDIR /app

# SQLite 默认数据目录（compose 在此挂 named volume）。/app 已属 10001，可直接建。
RUN mkdir -p /app/data

COPY --from=compile --chown=10001:10001 /app/apps/api/dist ./apps/api/dist
COPY --from=compile --chown=10001:10001 /app/packages/shared/dist ./packages/shared/dist
COPY --from=compile --chown=10001:10001 /app/tools/aol-validator/dist ./tools/aol-validator/dist

ENV NODE_ENV=production
ENV PORT=3088
# Inside a container the API must accept connections from the port mapping.
ENV HOST=0.0.0.0
EXPOSE 3088

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3088/api/health || exit 1

CMD ["node", "apps/api/dist/index.js"]
