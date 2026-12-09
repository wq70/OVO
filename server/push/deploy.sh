#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ ! -f .env ]; then
    if [ "$#" -ne 2 ]; then
        printf '%s\n' '首次部署：sh deploy.sh https://你的-OVO-网页地址 mailto:你的邮箱' >&2
        exit 2
    fi
    docker build -t ovo-background-setup:local .
    docker run --rm --user "$(id -u):$(id -g)" --volume "$PWD:/setup" --workdir /setup \
        --entrypoint node ovo-background-setup:local /app/setup.mjs "$1" "$2"
fi
docker compose up -d --build --wait
printf '%s\n' '后台已启动。使用 HTTPS 地址和 .env 中的 PUSH_CLIENT_TOKEN 在 OVO 配对。'
