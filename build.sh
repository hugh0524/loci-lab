#!/usr/bin/env bash
# ------------------------------------------------------------------
# build.sh — 重建整站，产物收进 dist/，最后跑 check.js 自检。
#
#   ./build.sh            # 渲染三语页面 + sitemap + 自检
#   ./build.sh --serve    # 构建后在 dist/ 起本地预览（:8080）
#
# 换机器开发只需要 Node ≥ 18（见 .nvmrc），没有别的依赖。
# Cloudflare Pages 那边不构建，只发布 dist/ —— 所以 dist/ 要一起提交。
# ------------------------------------------------------------------
set -euo pipefail
cd "$(dirname "$0")"

SERVE=0
for arg in "$@"; do
  case "$arg" in
    --serve) SERVE=1 ;;
    -h|--help) sed -n '3,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "未知参数：$arg（可用：--serve）" >&2; exit 2 ;;
  esac
done

if ! command -v node >/dev/null 2>&1; then
  echo "缺少 Node.js，装一个 ≥ 18 的版本后重试：https://nodejs.org" >&2
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 18 ]; then
  echo "Node 版本过低（当前 $(node -v)），需要 ≥ 18。" >&2
  exit 1
fi

node scripts/build.js
node scripts/check.js

PAGES="$(find dist -name '*.html' | wc -l | tr -d ' ')"
SIZE="$(du -sh dist | awk '{print $1}')"
printf '\n产物：dist/  %s 个页面  %s\n' "$PAGES" "$SIZE"

if command -v git >/dev/null 2>&1 && [ -d .git ]; then
  if [ -n "$(git status --porcelain dist 2>/dev/null)" ]; then
    printf 'dist/ 有更新，记得和源码一起提交：git add -A && git commit && git push\n'
  fi
fi

if [ "$SERVE" = 1 ]; then
  printf '\n本地预览：http://localhost:8080 （Ctrl+C 结束）\n'
  cd dist && python3 -m http.server 8080
fi
