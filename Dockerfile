FROM node:22-alpine

WORKDIR /app

# 先装依赖，利用镜像层缓存
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# 业务代码与静态资源
COPY server.js games-info.js ./
COPY games ./games
COPY public ./public

# 房间持久化目录（云上若为临时盘，重启会丢，不影响开新局）
RUN mkdir -p store

ENV NODE_ENV=production
ENV PORT=3200
EXPOSE 3200

CMD ["node", "server.js"]
