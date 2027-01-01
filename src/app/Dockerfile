FROM node:22-alpine AS build
WORKDIR /repo
COPY src/core ./src/core
COPY src/app/package.json src/app/package-lock.json ./src/app/
RUN cd src/app && npm ci
COPY assets ./assets
COPY src/app ./src/app
ARG VITE_SERVER=http://localhost:8000
RUN cd src/app && npm run build

FROM nginxinc/nginx-unprivileged:alpine
COPY --from=build /repo/src/app/dist /usr/share/nginx/html
