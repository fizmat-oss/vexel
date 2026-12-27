#!/usr/bin/env bash
# Customers of a hosted Vexel: each gets a private copy, with its own data, key and web address.
set -euo pipefail
cd "$(dirname "$0")"
usage() {
  cat <<'U'
sudo bash hosting/customer.sh <command>
  add NAME      after the payment: makes a private Vexel and prints its link
  link NAME     prints the link again
  list          every customer
  pause NAME    the subscription ended: stops it, keeps the data
  resume NAME   paid again: starts it
  update        builds this folder's version and moves every customer to it
  delete NAME   removes the customer and ALL their data (asks first)
U
  exit 1
}
[[ $EUID -eq 0 ]] || { echo "Run it with sudo."; exit 1; }
[[ -f .env ]] || { echo "Run hosting/setup.sh first."; exit 1; }
set -a; . ./.env; set +a
cmd="${1:-}"; name="${2:-}"; box="vexel-$name"; site="/etc/caddy/vexel/$name.caddy"

label() { docker inspect -f "{{index .Config.Labels \"$2\"}}" "$1"; }
customers() { docker ps -a --filter label=vexel.customer --format '{{.Label "vexel.customer"}}' | sort; }
known() { docker inspect "$box" >/dev/null 2>&1 || { echo "No customer named \"$name\"."; exit 1; }; }
create() { # name port
  docker create --name "vexel-$1" --label "vexel.customer=$1" --label "vexel.port=$2" \
    --init --restart unless-stopped --network vexel --dns 1.1.1.1 --dns 8.8.8.8 \
    --memory "${VEXEL_MEMORY:-3g}" --cpus "${VEXEL_CPUS:-2}" --pids-limit 512 --cap-drop ALL --security-opt no-new-privileges \
    --log-opt max-size=10m --log-opt max-file=3 \
    -p "127.0.0.1:$2:5174" -v "vexel-$1:/data" -e "VEXEL_PUBLIC_URL=https://$1.$VEXEL_DOMAIN" -e GROQ_API_KEY vexel >/dev/null
}
link() {
  local key
  for _ in $(seq 60); do
    key="$(docker exec "$box" node -p 'JSON.parse(require("fs").readFileSync("/data/remote.json","utf8")).key || ""' 2>/dev/null || true)"
    [[ -n "$key" ]] && { echo "https://$name.$VEXEL_DOMAIN/?key=$key"; return; }
    sleep 1
  done
  echo "Vexel did not start. Look at: docker logs $box" >&2; return 1
}

case "$cmd" in
  add|link|pause|resume|delete)
    [[ "$name" =~ ^[a-z0-9]([a-z0-9-]{0,28}[a-z0-9])?$ ]] || { echo "NAME: 1 to 30 small letters, numbers or dashes."; exit 1; } ;;
esac
case "$cmd" in
  add)
    if docker inspect "$box" >/dev/null 2>&1; then echo "\"$name\" exists already."; exit 1; fi
    # Never give a new customer somebody else's old data.
    if docker volume inspect "$box" >/dev/null 2>&1; then echo "Data of an earlier \"$name\" is still here. Choose another name."; exit 1; fi
    port=20000
    for c in $(customers); do p="$(label "vexel-$c" vexel.port)"; (( p >= port )) && port=$((p + 1)); done
    create "$name" "$port"
    docker start "$box" >/dev/null
    cat > "$site" <<C
$name.$VEXEL_DOMAIN {
	reverse_proxy 127.0.0.1:$port
	handle_errors {
		respond "This Vexel is paused or restarting. Try again in a minute." 503
	}
}
C
    systemctl reload caddy
    echo "Send this private link to $name (it is the key, so only to them):"
    link ;;
  link) known; link ;;
  list) docker ps -a --filter label=vexel.customer --format 'table {{.Label "vexel.customer"}}\t{{.Status}}\t{{.Label "vexel.port"}}' ;;
  pause) known; docker update --restart no "$box" >/dev/null; docker stop "$box" >/dev/null; echo "$name is paused. The data is kept." ;;
  resume) known; docker update --restart unless-stopped "$box" >/dev/null; docker start "$box" >/dev/null; link ;;
  update)
    docker build --pull -t vexel ..
    for c in $(customers); do
      port="$(label "vexel-$c" vexel.port)"; running="$(docker inspect -f '{{.State.Running}}' "vexel-$c")"
      docker stop "vexel-$c" >/dev/null; docker rm "vexel-$c" >/dev/null # the data is in the volume
      create "$c" "$port"
      if [[ "$running" == true ]]; then docker start "vexel-$c" >/dev/null; else docker update --restart no "vexel-$c" >/dev/null; fi
      echo "updated: $c"
    done ;;
  delete)
    known
    read -r -p "This deletes $name and all their videos, keys and settings for good. Type the name to confirm: " sure
    [[ "$sure" == "$name" ]] || { echo "Nothing was deleted."; exit 1; }
    docker stop "$box" >/dev/null; docker rm "$box" >/dev/null; docker volume rm "$box" >/dev/null; rm -f "$site"; systemctl reload caddy
    echo "$name is deleted." ;;
  *) usage ;;
esac
