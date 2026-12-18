#!/usr/bin/env bash
set -euo pipefail

project_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
cd "$project_dir"

port=${AIEA_PORT:-3000}
if [[ ! "$port" =~ ^[1-9][0-9]{0,4}$ ]] || (( port > 65535 )); then
  printf 'AIEA_PORT 必须是 1 到 65535 的整数。\n' >&2
  exit 1
fi

run_dir=cache
pid_file="$run_dir/aiea-$port.pid"
log_file="$run_dir/aiea-$port.log"
root_file="$run_dir/aiea-dev-root"
lock_dir="$run_dir/aiea-service.lock"
url="http://127.0.0.1:$port"

listener_pids() {
  lsof -nP -t -iTCP:"$port" -sTCP:LISTEN 2>/dev/null || true
}

process_command() {
  ps -p "$1" -o command= 2>/dev/null
}

is_project_next() {
  local pid=$1 cwd command
  [[ "$pid" =~ ^[1-9][0-9]*$ ]] || return 1
  cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p') || return 1
  [[ "$cwd" == "$project_dir" ]] || return 1
  command=$(process_command "$pid") || return 1
  case "$command" in
    "next-server (v"*|"next dev "*|"next start "*) return 0 ;;
    node\ *|*/node\ *) [[ "$command" == *"next/dist/bin/next dev "* || "$command" == *"node_modules/.bin/next dev "* ]] ;;
    *) return 1 ;;
  esac
}

running_launcher() {
  local pid command
  [[ -s "$pid_file" ]] && read -r pid < "$pid_file" && is_project_next "$pid" || return 1
  command=$(process_command "$pid") || return 1
  [[ "$command" == *"next/dist/bin/next dev --webpack -H 127.0.0.1 -p $port" ]] || return 1
  printf '%s\n' "$pid"
}

prepare_cache() {
  local previous_root backup cache_pid
  previous_root=$(cat "$root_file" 2>/dev/null || true)
  if [[ "$previous_root" != "$project_dir" && -d .next/dev ]]; then
    cache_pid=$(node -e '
      try { process.stdout.write(String(JSON.parse(require("node:fs").readFileSync(".next/dev/lock", "utf8")).pid)) }
      catch { process.exitCode = 1 }
    ' || true)
    if is_project_next "$cache_pid"; then
      printf '已有 AIEA 开发进程使用该缓存（PID %s）。\n' "$cache_pid" >&2
      return 1
    fi
    backup=$(mktemp -d "$run_dir/aiea-previous-next-dev.XXXXXX") || return 1
    mv -- .next/dev "$backup/dev" || return 1
    printf '旧开发缓存已移至 %s/dev。\n' "$backup"
  fi
  printf '%s\n' "$project_dir" > "$root_file"
}

start_service() {
  local listeners pid launcher deadline
  listeners=$(listener_pids)
  if [[ -n "$listeners" ]]; then
    for pid in $listeners; do
      if ! is_project_next "$pid"; then
        printf '端口 %s 被其他进程占用（PID %s）。\n' "$port" "$pid" >&2
        return 1
      fi
    done
    printf 'AIEA 已运行于 %s。\n' "$url"
    return 0
  fi

  command -v node >/dev/null && command -v curl >/dev/null || {
    printf '启动需要 Node.js 和 curl。\n' >&2
    return 1
  }
  if [[ ! -f node_modules/next/dist/bin/next ]]; then
    printf '缺少 Next.js 依赖，请先执行 npm install。\n' >&2
    return 1
  fi

  if running_launcher >/dev/null; then
    printf 'AIEA 进程仍在启动或退出，请稍后重试。\n' >&2
    return 1
  fi
  prepare_cache || return 1
  printf '\n[%s] 启动 AIEA\n' "$(date '+%Y-%m-%d %H:%M:%S')" >> "$log_file"
  nohup node node_modules/next/dist/bin/next dev --webpack -H 127.0.0.1 -p "$port" \
    </dev/null >> "$log_file" 2>&1 &
  launcher=$!
  printf '%s\n' "$launcher" > "$pid_file"

  deadline=$((SECONDS + 30))
  while kill -0 "$launcher" 2>/dev/null && (( SECONDS < deadline )); do
    for pid in $(listener_pids); do
      if is_project_next "$pid" && curl --fail --silent --max-time 1 --output /dev/null "$url/"; then
        printf 'AIEA 已启动于 %s。日志 %s。\n' "$url" "$log_file"
        return 0
      fi
    done
    sleep 0.25
  done

  if kill -0 "$launcher" 2>/dev/null; then
    kill -TERM "$launcher" 2>/dev/null || true
  else
    rm -f -- "$pid_file"
  fi
  printf 'AIEA 未能启动，请查看 %s。\n' "$log_file" >&2
  return 1
}

stop_service() {
  local listeners pid parent launcher target deadline waiting
  local targets=()
  listeners=$(listener_pids)
  launcher=$(running_launcher || true)
  for pid in $listeners; do
    if ! is_project_next "$pid"; then
      printf '端口 %s 被其他进程占用（PID %s）。\n' "$port" "$pid" >&2
      return 1
    fi
    parent=$(ps -p "$pid" -o ppid= 2>/dev/null | tr -d '[:space:]') || parent=
    if is_project_next "$parent"; then
      targets+=("$parent")
    else
      targets+=("$pid")
    fi
  done
  if [[ -n "$launcher" ]]; then targets+=("$launcher"); fi

  if [[ -z "$listeners" && -z "$launcher" ]]; then
    rm -f -- "$pid_file"
    printf 'AIEA 未运行。\n'
    return 0
  fi

  for target in "${targets[@]}"; do
    if is_project_next "$target"; then
      kill -TERM "$target" 2>/dev/null || true
    fi
  done

  deadline=$((SECONDS + 12))
  while (( SECONDS < deadline )); do
    waiting=
    for target in "${targets[@]}"; do
      if is_project_next "$target"; then waiting=1; fi
    done
    if [[ -z "$waiting" && -z "$(listener_pids)" ]]; then
      rm -f -- "$pid_file"
      printf 'AIEA 已停止。\n'
      return 0
    fi
    sleep 0.25
  done
  printf '等待 AIEA 停止超时，请检查端口 %s 和日志 %s。\n' "$port" "$log_file" >&2
  return 1
}

command -v lsof >/dev/null && command -v ps >/dev/null || {
  printf '管理服务需要 lsof 和 ps。\n' >&2
  exit 1
}
mkdir -p -- "$run_dir"
if ! mkdir -- "$lock_dir" 2>/dev/null; then
  printf '已有 AIEA 服务操作在执行。\n' >&2
  exit 1
fi
trap 'rmdir -- "$lock_dir"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

case "${1:-start}" in
  start) start_service ;;
  stop) stop_service ;;
  restart) stop_service && start_service ;;
  *) printf '用法：%s [start|stop|restart]\n' "$0" >&2; exit 2 ;;
esac
