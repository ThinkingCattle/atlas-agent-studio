FROM node:24-bookworm-slim
WORKDIR /opt/atlas
COPY --chmod=644 package*.json ./
RUN --mount=type=secret,id=proxy_ca NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --chmod=644 *.js ./
ENV HOME=/tmp/home OPENCODE_DISABLE_AUTOUPDATE=1 OPENCODE_DISABLE_DEFAULT_PLUGINS=1 OPENCODE_DISABLE_MODELS_FETCH=1 OPENCODE_DISABLE_LSP_DOWNLOAD=1 OPENCODE_DISABLE_SHARE=1
USER node
CMD ["node","/opt/atlas/worker.js"]
