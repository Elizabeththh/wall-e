ALTER TABLE equipment ADD COLUMN specialized boolean NOT NULL DEFAULT false;
ALTER TABLE applications ADD COLUMN equipment_id int REFERENCES equipment;
DROP INDEX one_pending;
CREATE UNIQUE INDEX one_pending ON applications(user_id,equipment_id)
  NULLS NOT DISTINCT WHERE decision IS NULL;
DROP INDEX certificates;
CREATE INDEX certificates ON applications(user_id,equipment_id,valid_until)
  INCLUDE(level) WHERE decision='approved';

CREATE FUNCTION certificate_level(uid int, scope_id int, day date)
RETURNS int LANGUAGE sql STABLE AS $$
  SELECT coalesce(max(level),0) FROM applications
  WHERE user_id=uid AND decision='approved' AND valid_until>=day
    AND equipment_id IS NOT DISTINCT FROM scope_id
$$;

CREATE FUNCTION qualified(uid int, eid int, day date)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT certificate_level(uid,CASE WHEN specialized THEN id END,day)>=level
    AND NOT EXISTS (SELECT FROM violations v JOIN bookings b ON b.id=v.booking_id
      WHERE b.user_id=uid AND v.revoked_at IS NULL AND v.blocked_until>now())
  FROM equipment WHERE id=eid
$$;

CREATE TABLE maintenance_windows (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  equipment_id int NOT NULL REFERENCES equipment,
  unit int NOT NULL CHECK (unit BETWEEN 1 AND 99),
  starts timestamp NOT NULL,
  ends timestamp NOT NULL,
  reason varchar(200) NOT NULL CHECK (trim(reason)<>''),
  created_by int NOT NULL REFERENCES users,
  CHECK (starts<ends AND starts::date=ends::date AND starts::time>='08:00'
    AND ends::time<='22:00' AND date_trunc('hour',starts)=starts AND date_trunc('hour',ends)=ends),
  EXCLUDE USING gist (equipment_id WITH =, unit WITH =, tsrange(starts,ends,'[)') WITH &&)
);

CREATE FUNCTION guard_window() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE device equipment;
BEGIN
  SELECT * INTO device FROM equipment WHERE id=NEW.equipment_id FOR UPDATE;
  IF NOT FOUND OR NEW.unit>device.quantity OR device.state<>'online' THEN
    RAISE EXCEPTION '请选择开放设备的有效机号';
  END IF;
  IF NEW.starts<=clock_timestamp()::timestamp OR NEW.starts::date>=current_date+14 THEN
    RAISE EXCEPTION '维护须安排在未来 14 天内';
  END IF;
  IF EXISTS (SELECT FROM booking_units WHERE equipment_id=NEW.equipment_id AND unit=NEW.unit
      AND tsrange(starts,ends,'[)') && tsrange(NEW.starts,NEW.ends,'[)')) THEN
    RAISE EXCEPTION '该机号已有预约，请调整维护时间';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_window BEFORE INSERT OR UPDATE ON maintenance_windows
FOR EACH ROW EXECUTE FUNCTION guard_window();

CREATE FUNCTION protect_schedule() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.specialized<>OLD.specialized AND EXISTS (
    SELECT FROM bookings WHERE equipment_id=OLD.id AND
      ((state='confirmed' AND ends>localtimestamp) OR (state='waiting' AND starts>localtimestamp))
  ) THEN RAISE EXCEPTION '请先处理未结束的预约与候补再切换证书类型'; END IF;
  IF EXISTS (SELECT FROM maintenance_windows WHERE equipment_id=OLD.id
    AND ends>localtimestamp AND (unit>NEW.quantity OR NEW.state<>'online'))
  THEN RAISE EXCEPTION '设备有未结束的维护计划'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_schedule BEFORE UPDATE OF specialized,quantity,state ON equipment
FOR EACH ROW EXECUTE FUNCTION protect_schedule();

DROP TRIGGER unit_guard ON booking_units;
CREATE OR REPLACE FUNCTION guard_unit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.unit>(SELECT quantity FROM equipment WHERE id=NEW.equipment_id FOR UPDATE) THEN
    RAISE EXCEPTION '机号超出设备台数';
  END IF;
  IF EXISTS (SELECT FROM maintenance_windows WHERE equipment_id=NEW.equipment_id AND unit=NEW.unit
      AND tsrange(starts,ends,'[)') && tsrange(NEW.starts,NEW.ends,'[)')) THEN
    RAISE EXCEPTION '该机号在维护时段内';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER unit_guard BEFORE INSERT OR UPDATE ON booking_units
FOR EACH ROW EXECUTE FUNCTION guard_unit();

CREATE PROCEDURE cancel_window(wid int) LANGUAGE plpgsql AS $$
DECLARE eid int;
BEGIN
  SELECT e.id INTO eid FROM equipment e JOIN maintenance_windows w ON w.equipment_id=e.id
    WHERE w.id=wid FOR UPDATE OF e;
  DELETE FROM maintenance_windows WHERE id=wid AND equipment_id=eid AND starts>clock_timestamp()::timestamp;
  IF NOT FOUND THEN RAISE EXCEPTION '维护不存在或已经开始'; END IF;
  CALL promote_waiting(eid);
END $$;

CREATE OR REPLACE FUNCTION free_units(eid int, a timestamp, z timestamp, qty int)
RETURNS int[] LANGUAGE sql STABLE AS $$
  SELECT COALESCE(array_agg(n ORDER BY n), '{}'::int[])
  FROM (
    SELECT n
    FROM generate_series(1, (SELECT quantity FROM equipment WHERE id = eid)) AS n
    WHERE NOT EXISTS (
      SELECT FROM booking_units
      WHERE equipment_id = eid AND unit = n AND tsrange(starts, ends, '[)') && tsrange(a, z, '[)')
    )
    AND NOT EXISTS (
      SELECT FROM maintenance_windows WHERE equipment_id=eid AND unit=n
        AND tsrange(starts,ends,'[)') && tsrange(a,z,'[)')
    )
    ORDER BY n
    LIMIT qty
  ) picked
$$;

CREATE OR REPLACE FUNCTION free_unit(eid int, a timestamp, z timestamp)
RETURNS int LANGUAGE sql STABLE AS $$
  SELECT (free_units(eid, a, z, 1))[1]
$$;

CREATE OR REPLACE FUNCTION reserve(
  uid int,
  eid int,
  a timestamp,
  z timestamp,
  note text,
  queue boolean,
  qty int DEFAULT 1
)
RETURNS bookings LANGUAGE plpgsql AS $$
DECLARE
  device equipment;
  result bookings;
  assigned int[];
BEGIN
  SELECT * INTO device FROM equipment WHERE id = eid FOR UPDATE;
  IF NOT FOUND OR NOT can_access(uid, eid) THEN
    RAISE EXCEPTION '当前院系暂未开放该仪器的预约权限' USING ERRCODE = '42501';
  END IF;
  IF device.state <> 'online' THEN
    RAISE EXCEPTION '该仪器当前暂未开放预约';
  END IF;
  IF qty IS NULL OR qty < 1 THEN
    RAISE EXCEPTION '预约台数至少为 1 台';
  END IF;
  IF qty > device.quantity THEN
    RAISE EXCEPTION '预约台数不能超过设备总台数（共 % 台）', device.quantity;
  END IF;
  IF a <= clock_timestamp()::timestamp OR a::date >= current_date + 14 OR a >= z OR a::date <> z::date
    OR a::time < '08:00' OR z::time > '22:00' OR a <> date_trunc('hour', a) OR z <> date_trunc('hour', z)
  THEN
    RAISE EXCEPTION '请选择未来 14 天内开放时段（08:00–22:00）的整点时间';
  END IF;
  PERFORM FROM users WHERE id = uid FOR UPDATE;
  IF NOT qualified(uid, eid, a::date) THEN
    RAISE EXCEPTION '操作证等级不足、已过期或账号处于停权期';
  END IF;
  assigned := free_units(eid, a, z, qty);
  IF COALESCE(array_length(assigned, 1), 0) < qty THEN
    IF NOT queue THEN
      RAISE EXCEPTION '当前时段可用台数不足，可调整台数或加入候补';
    END IF;
    INSERT INTO bookings(user_id, equipment_id, starts, ends, purpose, unit, quantity, state)
      VALUES(uid, eid, a, z, note, NULL, qty, 'waiting')
      RETURNING * INTO result;
    RETURN result;
  END IF;
  INSERT INTO bookings(user_id, equipment_id, starts, ends, purpose, unit, quantity, state)
    VALUES(uid, eid, a, z, note, assigned[1], qty, 'confirmed')
    RETURNING * INTO result;
  INSERT INTO booking_units(booking_id, equipment_id, unit, starts, ends)
    SELECT result.id, eid, u, a, z FROM unnest(assigned) AS u;
  RETURN result;
END $$;

CREATE OR REPLACE PROCEDURE promote_waiting(eid int)
LANGUAGE plpgsql AS $$
DECLARE
  device equipment;
  candidate bookings;
  assigned int[];
  reason text;
BEGIN
  SELECT * INTO device FROM equipment WHERE id = eid FOR UPDATE;
  IF NOT FOUND OR device.state <> 'online' THEN RETURN; END IF;
  PERFORM FROM users WHERE id IN (
    SELECT user_id FROM bookings WHERE equipment_id = device.id AND state = 'waiting'
      AND starts > localtimestamp
  ) ORDER BY id FOR UPDATE;
  FOR candidate IN
    SELECT * FROM bookings WHERE equipment_id = device.id AND state = 'waiting'
      AND starts > localtimestamp ORDER BY id FOR UPDATE
  LOOP
    IF candidate.starts <= clock_timestamp()::timestamp THEN CONTINUE; END IF;
    reason := NULL;
    IF NOT can_access(candidate.user_id, eid) THEN
      reason := '所在院系暂未开放该仪器';
    ELSIF NOT qualified(candidate.user_id, eid, candidate.starts::date) THEN
      reason := '操作证等级不足、已过期或账号处于停权期';
    ELSIF candidate.quantity > device.quantity THEN
      reason := '设备可用台数已调整，无法满足原预约数量';
    END IF;
    IF reason IS NOT NULL THEN
      UPDATE bookings SET state = 'invalid', invalid_reason = reason WHERE id = candidate.id;
    ELSE
      assigned := free_units(eid, candidate.starts, candidate.ends, candidate.quantity);
      IF COALESCE(array_length(assigned, 1), 0) = candidate.quantity THEN
        UPDATE bookings SET state = 'confirmed', unit = assigned[1] WHERE id = candidate.id;
        INSERT INTO booking_units(booking_id, equipment_id, unit, starts, ends)
          SELECT candidate.id, eid, u, candidate.starts, candidate.ends FROM unnest(assigned) AS u;
      END IF;
    END IF;
  END LOOP;
END $$;

DROP FUNCTION eligible(int,int,date);

CREATE VIEW daily_capacity AS
WITH horizon AS (
  SELECT greatest(current_date+time '08:00',date_trunc('hour',localtimestamp)+interval '1 hour') AS cutoff
), usage AS (
  SELECT equipment_id,starts::date AS day,extract(epoch FROM ends-greatest(starts,cutoff))/3600 AS booked,0 AS service
  FROM booking_units CROSS JOIN horizon WHERE starts>=current_date AND starts<current_date+14 AND ends>cutoff
  UNION ALL
  SELECT equipment_id,starts::date,0,extract(epoch FROM ends-greatest(starts,cutoff))/3600
  FROM maintenance_windows CROSS JOIN horizon WHERE starts>=current_date AND starts<current_date+14 AND ends>cutoff
)
SELECT e.id AS equipment_id,current_date+n AS day,
  coalesce(sum(u.booked),0)::int AS booked,coalesce(sum(u.service),0)::int AS service,
  CASE WHEN e.state='online' THEN e.quantity * CASE WHEN n=0 THEN least(14,greatest(0,21-extract(hour FROM localtimestamp)::int)) ELSE 14 END -coalesce(sum(u.service),0)::int ELSE 0 END AS capacity
FROM equipment e CROSS JOIN generate_series(0,13) n
LEFT JOIN usage u ON u.equipment_id=e.id AND u.day=current_date+n
GROUP BY e.id,n;
