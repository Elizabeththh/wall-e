#!/usr/bin/env bash
set -euo pipefail
umask 077
export PATH="$(pg_config --bindir):$PATH"
archive=${1:?请指定本项目生成的可信备份文件}
[[ -r "$archive" ]] || { echo '备份不可读' >&2; exit 1; }
temp=$(mktemp -d /tmp/walle-restore.XXXXXXXX)
cleanup() {
  if [[ -f "$temp/data/postmaster.pid" ]]; then
    pg_ctl -D "$temp/data" -m fast -w stop >/dev/null || return
  fi
  rm -rf -- "$temp"
}
trap cleanup EXIT
unset PGHOSTADDR PGSERVICE PGOPTIONS DATABASE_URL
export PGHOST="$temp" PGPORT=55433 PGUSER=walle PGDATABASE=postgres
initdb -D "$temp/data" --encoding=UTF8 --locale=C -U walle --auth-local=trust --auth-host=reject >/dev/null
pg_ctl -D "$temp/data" -l "$temp/log" -o "-c listen_addresses='' -k '$temp' -p 55433" -w start >/dev/null
psql -X -v ON_ERROR_STOP=1 -c 'CREATE EXTENSION btree_gist; CREATE EXTENSION pgcrypto'
pg_restore -l "$archive" | sed "/ SCHEMA - public /d" > "$temp/objects"
pg_restore --use-list="$temp/objects" --single-transaction --no-owner --no-privileges --dbname=postgres "$archive"
psql -X -v ON_ERROR_STOP=1 <<'SQL'
SET TIME ZONE 'Asia/Shanghai';
DO $$
BEGIN
  IF EXISTS (SELECT FROM sessions) THEN RAISE EXCEPTION '恢复库含有活动会话'; END IF;
  IF EXISTS (SELECT FROM allocation_errors) THEN RAISE EXCEPTION '机号明细异常'; END IF;
  IF EXISTS (SELECT FROM bookings b WHERE b.state IS DISTINCT FROM
      (SELECT e.state FROM booking_events e WHERE e.booking_id=b.id ORDER BY id DESC LIMIT 1))
    THEN RAISE EXCEPTION '预约事件和主单不符'; END IF;
  IF to_regclass('public.history_errors') IS NOT NULL THEN
    IF EXISTS (SELECT FROM history_errors) THEN RAISE EXCEPTION '预约事件链异常'; END IF;
  END IF;
  IF to_regclass('public.accounting_errors') IS NOT NULL THEN
    IF EXISTS (SELECT FROM accounting_errors) THEN RAISE EXCEPTION '配额对账失败'; END IF;
    IF EXISTS (SELECT FROM department_readers) THEN RAISE EXCEPTION '恢复库含有报表授权'; END IF;
    IF EXISTS (SELECT id FROM audit_history GROUP BY id HAVING count(*)>1)
      THEN RAISE EXCEPTION '归档审计编号重复'; END IF;
    RAISE NOTICE '归档记录 %，月报行数 %',(SELECT count(*) FROM audit_archive),(SELECT count(*) FROM monthly_usage);
  END IF;
  IF to_regclass('public.calendar_errors') IS NOT NULL THEN
    IF EXISTS (SELECT FROM calendar_errors) THEN RAISE EXCEPTION '日历与业务数据不一致'; END IF;
  ELSIF EXISTS (SELECT FROM booking_units b JOIN maintenance_windows w
    ON b.equipment_id=w.equipment_id AND b.unit=w.unit
    AND tsrange(b.starts,b.ends) && tsrange(w.starts,w.ends))
    THEN RAISE EXCEPTION '预约与维护冲突'; END IF;
END $$;
SELECT (SELECT count(*) FROM bookings) AS bookings,
       (SELECT count(*) FROM attendance) AS attendance,
       (SELECT count(*) FROM audit_log) AS audit_rows,
       (SELECT count(*) FROM department_usage) AS departments,
       (SELECT count(*) FROM sessions) AS sessions;
SQL
