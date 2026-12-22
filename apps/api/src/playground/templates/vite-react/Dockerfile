# Build context = project Vite/React (package.json + src/ + public/)
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi
COPY . .
# `/pg/{slug}/` khi mở từ bài chấm. Mặc định `/` cho preview localhost.
ARG PLAYGROUND_BASE=/
RUN if [ "$PLAYGROUND_BASE" = "/" ]; then npm run build; else npm run build -- --base "$PLAYGROUND_BASE"; fi

FROM nginx:alpine
COPY nginx-spa.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
