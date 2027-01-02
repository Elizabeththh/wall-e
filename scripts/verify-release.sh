#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
commit=$(git rev-parse HEAD)
archive=${1:-"release/预览勿提交-${commit:0:8}_高校实验室精密设备预约系统.zip"}
[[ -f "$archive" ]] || { echo '没有找到压缩包，请先打包' >&2; exit 1; }
# Only execute a byte-for-byte copy of the reviewed local commit.
git archive --format=zip "$commit" -- . ':(exclude)docs/superpowers/**' | cmp - "$archive" || {
  echo '压缩包与当前提交不一致，请重新打包' >&2; exit 1;
}
work=$(mktemp -d /tmp/walle-check.XXXXXXXX)
cleanup() {
  if [[ -f "$work/.local/data/postmaster.pid" ]]; then
    (cd "$work" && npm run db:stop) || return
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
unset DATABASE_URL PGHOST PGPORT PGUSER PGDATABASE PGHOSTADDR PGSERVICE PGOPTIONS
unzip -q "$archive" -d "$work"
cd "$work"
node -v
pg_config --version
npm ci --prefer-offline --no-audit --no-fund
npm run db:start
npm run db:init
npm run db:init
npm run db:check
npm run db:showcase
npm run db:verify
npm test | tee tests.log
grep -qx '# skipped 0' tests.log
npm run bench
backup=$(bash scripts/backup.sh)
npm run db:restore-test -- "$backup"
npm run test:browser
echo "已通过解压复测 $commit"
