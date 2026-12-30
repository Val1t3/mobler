# syntax=docker/dockerfile:1

# mobler with everything it needs, Claude Code included. Run it with compose.yaml: the port must stay
# on this computer, since the relay (server/claude-room) spends the Claude subscription of the user.

FROM oven/bun:1.4.0-slim AS bun

FROM node:26-slim AS base
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
# The Claude login is kept in a volume mounted here, which takes the owner of this folder.
RUN mkdir -p /app /home/node/.claude && chown node:node /app /home/node/.claude
USER node
ARG CLAUDE_CODE_VERSION=2.1.358
# In two steps, so that a failed download stops the build. What the installer leaves in the folder of the
# login would be copied into the volume, and make Claude Code report a lost configuration.
RUN curl -fsSL https://claude.ai/install.sh -o /tmp/install-claude.sh \
  && bash /tmp/install-claude.sh "$CLAUDE_CODE_VERSION" \
  && rm -rf /tmp/install-claude.sh /home/node/.claude/* /home/node/.claude.json \
  && /home/node/.local/bin/claude --version
ENV PATH=/home/node/.local/bin:$PATH \
  CLAUDE_CONFIG_DIR=/home/node/.claude \
  DISABLE_AUTOUPDATER=1
WORKDIR /app
COPY --chown=node:node package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY --chown=node:node . .
EXPOSE 5173

# The dev server. `docker compose up --watch dev` copies the changed files into the container.
FROM base AS dev
CMD ["node_modules/.bin/vite", "--host", "0.0.0.0", "--port", "5173", "--strictPort"]

# The production build, served by Vite: a static server would leave out the relay to Claude.
FROM base AS app
RUN bun run build
CMD ["node_modules/.bin/vite", "preview", "--host", "0.0.0.0", "--port", "5173", "--strictPort"]
