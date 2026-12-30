#!/usr/bin/env bash
set -euo pipefail

root=$(git rev-parse --show-toplevel)
revision=$(git rev-parse HEAD)
short_revision=${revision:0:12}
cd "$root/frontend"

export CI=true
export VITE_DOCKBENCH_PRIVY_LOGIN_MODULE="/assets/privy-auth-${short_revision}.js"
export VITE_DOCKBENCH_STELLAR_CHAT_MODULE="/assets/mpp-chat/stellar-chat-${short_revision}.js"
export VITE_DOCKBENCH_STELLAR_FAUCET=1
export VITE_DOCKBENCH_HOSTING_MPP=1

npx --yes pnpm@10.12.4 install --frozen-lockfile
npx --yes pnpm@10.12.4 build
DOCKBENCH_AUTH_DIST="$PWD/dist/assets" DOCKBENCH_AUTH_REV="$short_revision" node build-privy-login.mjs
DOCKBENCH_CHAT_DIST="$PWD/dist/assets/mpp-chat" DOCKBENCH_CHAT_REV="$short_revision" node build-stellar-chat.mjs

test -s dist/index.html
test -s "dist/assets/privy-auth-${short_revision}.js"
test -s "dist/assets/mpp-chat/stellar-chat-${short_revision}.js"
