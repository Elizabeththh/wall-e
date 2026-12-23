CREATE TABLE audit_archive (
  LIKE audit_log INCLUDING CONSTRAINTS,
  PRIMARY KEY (happened_at,id),
  FOREIGN KEY (actor_id) REFERENCES users
) PARTITION BY RANGE (happened_at);
CREATE INDEX archived_cursor ON audit_archive(id DESC);
CREATE INDEX audit_time ON audit_log(happened_at);

CREATE VIEW audit_history AS
SELECT * FROM audit_log UNION ALL SELECT * FROM audit_archive;

CREATE OR REPLACE VIEW audit_summary WITH (security_barrier=true) AS
SELECT id,happened_at,actor_id,transaction_id,entity,object_id,operation FROM audit_history;

CREATE FUNCTION archive_month(target date) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  lower_bound timestamptz := target::timestamp AT TIME ZONE 'Asia/Shanghai';
  upper_bound timestamptz := (target+interval '1 month') AT TIME ZONE 'Asia/Shanghai';
  moved bigint;
BEGIN
  IF target IS NULL OR NOT isfinite(target) OR extract(day FROM target)<>1 OR upper_bound>now() THEN
    RAISE EXCEPTION '仅可按月归档已结束的自然月';
  END IF;
  LOCK TABLE audit_archive IN SHARE ROW EXCLUSIVE MODE;
  IF NOT EXISTS (SELECT FROM audit_log WHERE happened_at>=lower_bound AND happened_at<upper_bound)
  THEN RETURN 0; END IF;
  EXECUTE format('CREATE TABLE IF NOT EXISTS %I PARTITION OF audit_archive FOR VALUES FROM (%L) TO (%L)',
    'audit_archive_'||to_char(target,'YYYYMM'),lower_bound,upper_bound);
  WITH moved_rows AS (
    DELETE FROM audit_log WHERE happened_at>=lower_bound AND happened_at<upper_bound
    RETURNING *
  )
  INSERT INTO audit_archive SELECT * FROM moved_rows;
  GET DIAGNOSTICS moved=ROW_COUNT;
  RETURN moved;
END $$;
