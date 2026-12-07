FROM node:26-alpine

# Official Node images no longer bundle yarn (removed with corepack in Node 25)
RUN npm install -g yarn@1.22.1

WORKDIR /app

COPY package.json yarn.lock ./

RUN yarn install --frozen-lockfile

COPY . .

CMD ["yarn", "dev"]
