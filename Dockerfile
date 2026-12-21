# Spark web - zero npm dependencies, just Node.
FROM node:22-alpine

WORKDIR /app

COPY package.json ./
COPY lib ./lib
COPY renderer ./renderer
COPY web ./web

ENV PORT=3000
EXPOSE 3000

CMD ["node", "web/server.js"]
