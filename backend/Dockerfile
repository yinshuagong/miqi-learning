# ============================================================================
# 米奇学习大闯关 - 后端 Dockerfile
# 基础镜像：Node.js 20 Alpine（体积小、安全）
# ============================================================================

FROM node:20-alpine

# 设置工作目录
WORKDIR /app

# 先复制 package.json 和 package-lock.json，利用 Docker 层缓存
# 只有依赖变化时才重新执行 npm install
COPY package.json package-lock.json ./

# 安装生产依赖（包括 devDependencies 以支持 migrate/seed 脚本）
# 如果只需要生产依赖，改用 npm ci --omit=dev
RUN npm ci

# 复制源代码
COPY src ./src

# 暴露后端服务端口
EXPOSE 3000

# 设置运行环境
ENV NODE_ENV=production

# 启动后端服务
CMD ["node", "src/server.js"]
