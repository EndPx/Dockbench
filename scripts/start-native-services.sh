#!/usr/bin/env bash
set -euo pipefail

state="$HOME/.local/state/dockbench"
postgres_bin="/usr/lib/postgresql/18/bin"
redis_package="$state/redis-packages/unpacked"
redis_bin="$redis_package/usr/bin"
export LD_LIBRARY_PATH="$redis_package/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"

if [[ ! -f "$state/postgres/PG_VERSION" || ! -d "$state/redis" ||
      ! -x "$postgres_bin/pg_ctl" || ! -x "$redis_bin/redis-server" || ! -x "$redis_bin/redis-cli" ]]; then
    echo "Initialize the dedicated Dockbench PostgreSQL cluster and extract the Redis packages in WSL first." >&2
    exit 1
fi

if ! "$postgres_bin/pg_ctl" -D "$state/postgres" status >/dev/null; then
    "$postgres_bin/pg_ctl" -D "$state/postgres" -l "$state/postgres.log" \
        -o "-h 127.0.0.1 -p 55432 -k '$state' -c shared_buffers=32MB -c max_connections=30" -w start
fi

redis_cli=("$redis_bin/redis-cli" -h 127.0.0.1 -p 56379)
if ! "${redis_cli[@]}" ping 2>/dev/null | grep -qx PONG; then
    "$redis_bin/redis-server" --bind 127.0.0.1 --port 56379 --protected-mode yes \
        --dir "$state/redis" --pidfile "$state/redis/redis.pid" --logfile "$state/redis/redis.log" \
        --save "" --appendonly no --daemonize yes
fi

"$postgres_bin/pg_isready" -h 127.0.0.1 -p 55432
for ((attempt=0; attempt<25; attempt++)); do
    if "${redis_cli[@]}" ping 2>/dev/null | grep -qx PONG; then
        echo "Dockbench Redis is ready on 127.0.0.1:56379."
        exit 0
    fi
    sleep 0.2
done
echo "Dockbench Redis failed to become ready. See $state/redis/redis.log." >&2
exit 1
