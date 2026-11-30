# Se construye desde la raíz del repositorio para incluir shared/ (el mismo motor de la demo).
FROM node:22-alpine
WORKDIR /app
COPY package.json ./package.json
COPY shared ./shared
COPY tecnico/copiloto-core ./tecnico/copiloto-core
WORKDIR /app/tecnico/copiloto-core
ENV NODE_ENV=production
USER node
EXPOSE 8080
HEALTHCHECK CMD wget -qO- http://localhost:8080/health || exit 1
CMD ["node", "src/server.js"]
