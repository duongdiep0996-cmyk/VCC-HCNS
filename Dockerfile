# Triển khai bằng Docker (tuỳ chọn)
#   docker build -t vccons-hcns .
#   docker run -d --name vccons-hcns -p 3200:3200 -v /srv/vccons-hcns/data:/app/data --env-file .env --restart unless-stopped vccons-hcns
FROM node:24-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server ./server
# Giao diện (React): bản build đã commit sẵn trong frontend/dist
COPY frontend/dist ./frontend/dist
COPY scripts ./scripts
ENV NODE_ENV=production DATA_DIR=/app/data
EXPOSE 3200
CMD ["node", "server/index.js"]
