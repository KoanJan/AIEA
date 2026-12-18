#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 2 ]]; then
  printf '请直接运行对应的启停脚本，无需传参。\n' >&2
  exit 2
fi
mode=$1
action=$2
case "$mode" in
  dev)
    host=127.0.0.1
    next_args=(dev --webpack)
    startup_timeout=30
    ;;
  prod)
    host=0.0.0.0
    next_args=(start)
    startup_timeout=60
    ;;
  *) exit 2 ;;
esac

project_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
cd "$project_dir"
port=${AIEA_PORT:-3000}
if [[ ! "$port" =~ ^[1-9][0-9]{0,4}$ ]] || (( port > 65535 )); then
  printf 'AIEA_PORT 必须是 1 到 65535 的整数。\n' >&2
  exit 1
fi

run_dir=cache
pid_file="$run_dir/aiea-$mode-$port.pid"
log_file="$run_dir/aiea-$mode-$port.log"
lock_dir="$run_dir/aiea-service.lock"
next_cli=node_modules/next/dist/bin/next
url="http://127.0.0.1:$port"

listener_pids() {
  local pids=
  if command -v ss >/dev/null; then
    pids=$(ss -H -ltnp "sport = :$port" 2>/dev/null | grep -oE 'pid=[0-9]+' | cut -d= -f2 | sort -u) || true
  fi
  if [[ -z "$pids" ]]; then
    pids=$(lsof -nP -t -iTCP:"$port" -sTCP:LISTEN 2>/dev/null) || true
  fi
  printf '%s\n' "$pids"
}

is_project_next() {
  local pid=$1 cwd command
  [[ "$pid" =~ ^[1-9][0-9]*$ ]] || return 1
  cwd=$(readlink "/proc/$pid/cwd" 2>/dev/null) || true
  if [[ -z "$cwd" ]]; then
    cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p') || return 1
  fi
  [[ "$cwd" == "$project_dir" ]] || return 1
  command=$(ps -ww -p "$pid" -o command= 2>/dev/null) || return 1
  case "$command" in
    "next-server (v"*|"next dev "*|"next start "*|*"node_modules/.bin/next dev "*|*"node_modules/.bin/next start "*|*"$next_cli dev "*|*"$next_cli start "*) return 0 ;;
    *) return 1 ;;
  esac
}

process_start_time() {
  LC_ALL=C ps -p "$1" -o lstart= 2>/dev/null
}

running_launcher() {
  local pid started_at
  [[ -s "$pid_file" ]] || return 1
  {
    IFS= read -r pid && IFS= read -r started_at
  } < "$pid_file" || return 1
  [[ -n "$started_at" ]] && is_project_next "$pid" &&
    [[ "$(process_start_time "$pid")" == "$started_at" ]] || return 1
  printf '%s\n' "$pid"
}

check_listeners() {
  local launcher=$1 listeners=$2 pid parent
  for pid in $listeners; do
    if [[ -n "$launcher" ]]; then
      if [[ "$pid" == "$launcher" ]]; then
        continue
      fi
      # next dev runs the listening server as a child of the CLI.
      parent=$(ps -p "$pid" -o ppid= 2>/dev/null | tr -d '[:space:]') || parent=
      if [[ "$parent" == "$launcher" ]] && is_project_next "$pid"; then
        continue
      fi
    fi
    printf '端口 %s 被其他进程占用（PID %s），请用对应的脚本停止该服务。\n' "$port" "$pid" >&2
    return 1
  done
}

prepare_dev_cache() {
  local root_file="$run_dir/aiea-dev-root" previous_root backup cache_pid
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
  local listeners launcher started_at deadline
  launcher=$(running_launcher || true)
  listeners=$(listener_pids)
  check_listeners "$launcher" "$listeners" || return 1
  if [[ -n "$listeners" ]]; then
    printf 'AIEA (%s) 已运行于 %s。\n' "$mode" "$url"
    return 0
  fi
  if [[ -n "$launcher" ]]; then
    printf 'AIEA (%s) 仍在启动或退出，请稍后重试。\n' "$mode" >&2
    return 1
  fi
  command -v node >/dev/null && command -v curl >/dev/null || {
    printf '启动需要 Node.js 和 curl。\n' >&2
    return 1
  }
  if [[ ! -f "$next_cli" ]]; then
    printf '缺少 Next.js 依赖，请先执行 npm ci。\n' >&2
    return 1
  fi

  if [[ "$mode" == dev ]]; then
    prepare_dev_cache || return 1
  else
    printf '\n[%s] 构建 AIEA (prod)\n' "$(date '+%Y-%m-%d %H:%M:%S')" >> "$log_file"
    if ! node "$next_cli" build >> "$log_file" 2>&1; then
      printf 'next build 失败，请查看 %s。\n' "$log_file" >&2
      return 1
    fi
  fi

  printf '\n[%s] 启动 AIEA (%s)\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$mode" >> "$log_file"
  nohup node "$next_cli" "${next_args[@]}" -H "$host" -p "$port" \
    </dev/null >> "$log_file" 2>&1 &
  launcher=$!
  if ! started_at=$(process_start_time "$launcher") || [[ -z "$started_at" ]] ||
    ! printf '%s\n%s\n' "$launcher" "$started_at" > "$pid_file"; then
    kill -TERM "$launcher" 2>/dev/null || true
    printf '无法记录 AIEA 进程，请查看 %s。\n' "$log_file" >&2
    return 1
  fi

  deadline=$((SECONDS + startup_timeout))
  while kill -0 "$launcher" 2>/dev/null && (( SECONDS < deadline )); do
    listeners=$(listener_pids)
    if [[ -n "$listeners" ]]; then
      check_listeners "$launcher" "$listeners" || break
      if curl --noproxy '*' --fail --silent --location --max-time 3 --output /dev/null "$url/"; then
        printf 'AIEA (%s) 已启动于 %s。日志 %s。\n' "$mode" "$url" "$log_file"
        return 0
      fi
    fi
    sleep 0.25
  done

  if kill -0 "$launcher" 2>/dev/null; then
    kill -TERM "$launcher" 2>/dev/null || true
  else
    rm -f -- "$pid_file"
  fi
  printf 'AIEA (%s) 未能启动，请查看 %s。\n' "$mode" "$log_file" >&2
  return 1
}

stop_service() {
  local listeners launcher deadline
  launcher=$(running_launcher || true)
  listeners=$(listener_pids)
  check_listeners "$launcher" "$listeners" || return 1
  if [[ -z "$launcher" ]]; then
    rm -f -- "$pid_file"
    printf 'AIEA (%s) 未运行。\n' "$mode"
    return 0
  fi

  kill -TERM "$launcher" 2>/dev/null || true
  deadline=$((SECONDS + 12))
  while (( SECONDS < deadline )); do
    if ! running_launcher >/dev/null && [[ -z "$(listener_pids)" ]]; then
      rm -f -- "$pid_file"
      printf 'AIEA (%s) 已停止。\n' "$mode"
      return 0
    fi
    sleep 0.25
  done
  printf '等待 AIEA (%s) 停止超时，请检查端口 %s 和日志 %s。\n' "$mode" "$port" "$log_file" >&2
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

case "$action" in
  start) start_service ;;
  stop) stop_service ;;
  restart) stop_service && start_service ;;
  *) exit 2 ;;
esac
