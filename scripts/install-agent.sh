#!/usr/bin/env bash
set -euo pipefail

SOURCE_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET_ROOT="${1:-}"
SKIP_PI_CHECK="${SKIP_PI_CHECK:-0}"

usage() {
  cat <<'EOF'
Usage:
  scripts/install-agent.sh <target-project-dir>

Options:
  SKIP_PI_CHECK=1  Skip checking whether the Pi CLI is available.

Examples:
  bash scripts/install-agent.sh ~/projects/my-app
  SKIP_PI_CHECK=1 bash scripts/install-agent.sh /mnt/e/Project/my-app
EOF
}

info() {
  printf '\033[1;34m[harness-agent]\033[0m %s\n' "$*"
}

warn() {
  printf '\033[1;33m[harness-agent]\033[0m %s\n' "$*"
}

fail() {
  printf '\033[1;31m[harness-agent]\033[0m %s\n' "$*" >&2
  exit 1
}

resolve_target() {
  mkdir -p "$TARGET_ROOT"
  cd -- "$TARGET_ROOT" && pwd
}

check_source() {
  [[ -d "$SOURCE_ROOT/.pi" ]] || fail "Source .pi directory not found: $SOURCE_ROOT/.pi"
  [[ -d "$SOURCE_ROOT/.pi/agents" ]] || fail "Source .pi/agents directory not found"
  [[ -d "$SOURCE_ROOT/.pi/skills" ]] || fail "Source .pi/skills directory not found"
  [[ -d "$SOURCE_ROOT/.pi/prompts" ]] || fail "Source .pi/prompts directory not found"
  [[ -d "$SOURCE_ROOT/.pi/harness" ]] || fail "Source .pi/harness directory not found"
}

check_pi_cli() {
  if [[ "$SKIP_PI_CHECK" == "1" ]]; then
    warn "Skipping Pi CLI check."
    return
  fi

  if command -v pi >/dev/null 2>&1; then
    info "Pi CLI: $(pi --version 2>/dev/null || printf 'installed')"
    return
  fi

  warn "Pi CLI was not found in this shell."
  warn "Install Pi CLI, then run this project with 'pi'."
}

backup_existing() {
  local target="$1"
  local rel="$2"
  local stamp="$3"
  local dst="$target/$rel"
  local backup="$target/.harness-agent-backup/$stamp/$rel"

  if [[ -e "$dst" ]]; then
    mkdir -p "$(dirname -- "$backup")"
    cp -a "$dst" "$backup"
    info "Backed up $rel"
  fi
}

install_path() {
  local target="$1"
  local rel="$2"
  local stamp="$3"
  local src="$SOURCE_ROOT/$rel"
  local dst="$target/$rel"

  [[ -e "$src" ]] || fail "Source path missing: $rel"
  backup_existing "$target" "$rel" "$stamp"

  if [[ -d "$src" ]]; then
    mkdir -p "$dst"
    cp -a "$src/." "$dst/"
  else
    mkdir -p "$(dirname -- "$dst")"
    cp -a "$src" "$dst"
  fi

  info "Installed $rel"
}

write_install_note() {
  local target="$1"
  local stamp="$2"

  mkdir -p "$target/.pi"
  cat > "$target/.pi/harness-agent.install.json" <<EOF
{
  "name": "harness-agent",
  "installedAt": "$stamp",
  "source": "$SOURCE_ROOT",
  "backupDir": ".harness-agent-backup/$stamp"
}
EOF
}

main() {
  if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
    usage
    exit 0
  fi

  if [[ -z "$TARGET_ROOT" ]]; then
    usage
    fail "Target project directory is required. Use '.' to install into the current directory."
  fi

  local target
  local stamp
  target="$(resolve_target)"
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"

  check_source
  check_pi_cli

  if [[ "$target" == "$SOURCE_ROOT" ]]; then
    fail "Target is the agent source repository. Choose another Pi project, or run 'pi' here directly."
  fi

  info "Source: $SOURCE_ROOT"
  info "Target: $target"

  install_path "$target" ".pi" "$stamp"
  write_install_note "$target" "$stamp"

  cat <<EOF

Harness agent installed.

Next:

  cd "$target"
  pi

Try:

  /harness-plan <spec or requirements>
  /harness-code <task>
  /harness-review

Backups, if any:

  $target/.harness-agent-backup/$stamp

EOF
}

main "$@"
