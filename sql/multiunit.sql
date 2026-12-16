-- Upgrade to atomic multi-unit bookings and friendly invalidation reasons.
ALTER TABLE bookings ADD COLUMN quantity int NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 99);
ALTER TABLE bookings ADD COLUMN invalid_reason varchar(200);

CREATE TABLE booking_units (
  booking_id int NOT NULL REFERENCES bookings ON DELETE CASCADE,
  equipment_id int NOT NULL REFERENCES equipment,
  unit int NOT NULL CHECK (unit BETWEEN 1 AND 99),
  starts timestamp NOT NULL,
  ends timestamp NOT NULL,
  PRIMARY KEY (booking_id, unit),
  CONSTRAINT no_unit_overlap EXCLUDE USING gist
    (equipment_id WITH =, unit WITH =, tsrange(starts, ends, '[)') WITH &&)
);
CREATE INDEX booking_units_equipment_day ON booking_units(starts, equipment_id);

INSERT INTO booking_units(booking_id, equipment_id, unit, starts, ends)
SELECT id, equipment_id, unit, starts, ends
FROM bookings
WHERE state = 'confirmed' AND unit IS NOT NULL;

ALTER TABLE bookings DROP CONSTRAINT IF EXISTS no_overlap;
DROP TRIGGER IF EXISTS unit_guard ON bookings;

CREATE OR REPLACE FUNCTION guard_unit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.unit > (SELECT quantity FROM equipment WHERE id = NEW.equipment_id FOR UPDATE) THEN
    RAISE EXCEPTION '机号超出设备台数';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER unit_guard BEFORE INSERT OR UPDATE OF equipment_id, unit ON booking_units
FOR EACH ROW EXECUTE FUNCTION guard_unit();

CREATE OR REPLACE FUNCTION guard_quantity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.quantity < OLD.quantity AND EXISTS (
    SELECT FROM booking_units bu
    JOIN bookings b ON b.id = bu.booking_id
    WHERE bu.equipment_id = OLD.id AND b.state = 'confirmed' AND bu.ends > localtimestamp
      AND bu.unit > NEW.quantity
  ) THEN
    RAISE EXCEPTION '待移除的机号仍有排期，请先处理预约';
  END IF;
  RETURN NEW;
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
    ORDER BY n
    LIMIT qty
  ) picked
$$;

CREATE OR REPLACE FUNCTION free_unit(eid int, a timestamp, z timestamp)
RETURNS int LANGUAGE sql STABLE AS $$
  SELECT (free_units(eid, a, z, 1))[1]
$$;

DROP FUNCTION IF EXISTS reserve(int, int, timestamp, timestamp, text, boolean);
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
  IF NOT eligible(uid, device.level, a::date) THEN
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
    ELSIF NOT eligible(candidate.user_id, device.level, candidate.starts::date) THEN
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

CREATE OR REPLACE PROCEDURE cancel_booking(actor int, bid int)
LANGUAGE plpgsql AS $$
DECLARE
  device equipment;
  original bookings;
BEGIN
  SELECT e.* INTO device FROM equipment e JOIN bookings b ON e.id = b.equipment_id
    WHERE b.id = bid FOR UPDATE OF e;
  SELECT * INTO original FROM bookings WHERE id = bid FOR UPDATE;
  IF NOT FOUND OR (original.user_id <> actor AND NOT EXISTS (
    SELECT FROM users WHERE id = actor AND admin
  )) THEN
    RAISE EXCEPTION '无权操作此预约' USING ERRCODE = '42501';
  END IF;
  IF original.state NOT IN ('confirmed', 'waiting') OR original.starts <= clock_timestamp()::timestamp THEN
    RAISE EXCEPTION '只能取消尚未开始的预约或候补';
  END IF;
  DELETE FROM booking_units WHERE booking_id = bid;
  UPDATE bookings SET state = 'cancelled' WHERE id = bid;
  IF original.state = 'waiting' THEN RETURN; END IF;

  CALL promote_waiting(device.id);
END $$;

CREATE OR REPLACE VIEW schedule AS
SELECT
  b.id,
  b.equipment_id,
  b.user_id,
  b.starts,
  b.ends,
  b.purpose,
  b.state,
  b.created_at,
  CASE
    WHEN b.state = 'waiting' AND b.starts <= localtimestamp THEN 'expired'
    WHEN b.state = 'confirmed' AND b.ends <= localtimestamp THEN 'completed'
    WHEN b.state = 'confirmed' AND b.starts <= localtimestamp THEN 'running'
    ELSE b.state
  END AS status,
  b.unit,
  b.quantity,
  b.invalid_reason,
  COALESCE(
    ARRAY(SELECT bu.unit FROM booking_units bu WHERE bu.booking_id = b.id ORDER BY bu.unit),
    '{}'::int[]
  ) AS units
FROM bookings b;
