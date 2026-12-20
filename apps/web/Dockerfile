FROM node:22-bookworm-slim AS build
WORKDIR /studio
COPY . .
RUN npm ci --no-fund --no-audit && npm run build

FROM nginx:stable-alpine
COPY --from=build /studio/apps/web/dist /usr/share/nginx/html
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 8080
