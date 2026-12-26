#!/usr/bin/env bash
# ------------------------------------------------------------------
# scripts/deploy-pages.sh — 把 dist/ 直传到 Cloudflare Pages。
#
#   ./scripts/deploy-pages.sh            # 项目名默认 locilab
#   ./scripts/deploy-pages.sh my-name    # 指定项目名
#
# 注意：这是 Direct Upload（直传）方式。Cloudflare 规定直传项目事后
# 无法接 GitHub 自动部署，要自动部署必须新建项目并改绑域名。
# 若之后要接 Git，请在控制台走「连接到 Git」新建项目，删掉这里的直传项目。
#
# 首次运行会要求 wrangler 登录（会打开浏览器授权）。
# ------------------------------------------------------------------
set -euo pipefail
cd "$(dirname "$0")/.."

PROJECT="${1:-locilab}"

if [ ! -d dist ] || [ -z "$(ls -A dist 2>/dev/null)" ]; then
  echo "dist/ 为空，先构建。" >&2
  ./build.sh
fi

if ! command -v npx >/dev/null 2>&1; then
  echo "缺少 npx（需要 Node ≥ 18）。" >&2
  exit 1
fi

echo "部署 dist/ → Cloudflare Pages 项目：$PROJECT"
npx --yes wrangler@4 pages deploy dist --project-name "$PROJECT" --commit-dirty=true
