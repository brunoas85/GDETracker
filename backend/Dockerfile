# Imagen oficial de Playwright: trae Chromium + todas las dependencias de
# sistema ya instaladas (evita tener que hacer apt-get en el build de Render,
# que en su entorno nativo no tiene permisos para eso). El tag de versión
# debe matchear la versión de "playwright" instalada en package-lock.json.
FROM mcr.microsoft.com/playwright:v1.63.0-jammy

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

ENV NODE_ENV=production
EXPOSE 4004

CMD ["node", "server.js"]
