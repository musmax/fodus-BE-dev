FROM node:22-alpine

WORKDIR /usr/src/node-app

COPY package*.json ./

RUN npm ci --omit=dev

COPY --chown=node:node . .

USER node

ENV NODE_ENV=production
ENV PORT=3030
EXPOSE 3030

CMD ["node", "src/index.js"]