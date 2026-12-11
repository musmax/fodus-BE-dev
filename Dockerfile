FROM node:22-alpine

RUN npm install -g yarn@1.22.22

RUN mkdir -p /usr/src/node-app && chown -R node:node /usr/src/node-app

WORKDIR /usr/src/node-app

COPY --chown=node:node package.json yarn.lock ./

USER node

RUN yarn install --pure-lockfile

COPY --chown=node:node . .

ENV NODE_ENV=production
ENV PORT=3030
EXPOSE 3030

CMD ["node", "src/index.js"]