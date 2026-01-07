FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev
COPY index.js ./
COPY messageStore.js ./
COPY statsStore.js ./
COPY feedbackStore.js ./
COPY spamGuard.js ./
EXPOSE 3001
CMD ["node", "index.js"]
