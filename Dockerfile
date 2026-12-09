# Imagem do argus-mcp em modo HTTP (conector remoto).
# Serve em $PORT (padrão 8080), como o Cloud Run e o Render esperam.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
USER node
EXPOSE 8080
CMD ["node", "src/http.js"]
