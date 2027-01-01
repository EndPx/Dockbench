#!/usr/bin/env bash
set -euo pipefail
umask 077

readonly root=/opt/dockbench-hermes
readonly compose_file="$root/repo/deploy/hermes-pilot/compose.yaml"
readonly volume=dockbench-hermes-pilot-data
readonly router_file="$root/repo/deploy/hermes-pilot/compose.router.yaml"
readonly router_credentials="$root/router-credentials/credentials.json"
readonly compose=(/usr/bin/docker compose --project-name dockbench-hermes-pilot --file "$compose_file" --file "$router_file")
readonly action="${SSH_ORIGINAL_COMMAND:-${1:-}}"

case "$action" in status|start|stop|router|history|chat) ;; *) exit 64 ;; esac

if [[ "$action" == history ]]; then
  exec /usr/bin/python3 -B "$root/repo/deploy/hermes-pilot/hermes_chat.py" history
fi

exec 9>"$root/control.lock"
if [[ "$action" == chat ]]; then
  if ! flock -n 9; then
    printf '{"status":409,"error":"Hermes is busy. Wait for the current request."}\n'
    exit 0
  fi
  exec /usr/bin/python3 -B "$root/repo/deploy/hermes-pilot/hermes_chat.py" chat
fi
flock -w 25 9

if [[ "$action" == start ]]; then
  if ! /usr/bin/docker volume inspect "$volume" >/dev/null 2>&1; then
    /usr/bin/docker volume create --label io.dockbench.managed-hermes=pilot "$volume" >/dev/null
  fi
  label="$(/usr/bin/docker volume inspect --format '{{index .Labels "io.dockbench.managed-hermes"}}' "$volume")"
  [[ "$label" == pilot ]]
  services=(hermes)
  if [[ -s "$router_credentials" ]]; then services+=(router); fi
  "${compose[@]}" up --detach --no-deps --pull never "${services[@]}" >&2
elif [[ "$action" == stop ]]; then
  "${compose[@]}" down >&2
elif [[ "$action" == router ]]; then
  /usr/bin/python3 "$root/repo/deploy/hermes-pilot/router.py" --write-credentials
fi

running=false
if [[ -n "$("${compose[@]}" ps --status running --quiet hermes)" ]]; then
  running=true
fi
printf '{"available":true,"running":%s}\n' "$running"
