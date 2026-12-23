-- Validate the old representation before discarding repeated facts.
LOCK TABLE equipment, bookings, booking_units, maintenance_windows IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM allocation_errors) THEN
    RAISE EXCEPTION '旧库机号明细不一致，请先核对 allocation_errors' USING ERRCODE='23514';
  END IF;
END $$;

CREATE VIEW calendar_source AS
  SELECT b.equipment_id,u.unit,tsrange(b.starts,b.ends,'[)') AS span
  FROM bookings b JOIN booking_units u ON u.booking_id=b.id
  UNION ALL
  SELECT equipment_id,unit,tsrange(starts,ends,'[)') FROM maintenance_windows;

CREATE TABLE unit_calendar (
  equipment_id int NOT NULL REFERENCES equipment,
  unit int NOT NULL CHECK (unit BETWEEN 1 AND 99),
  span tsrange NOT NULL CHECK (NOT isempty(span)),
  CONSTRAINT no_calendar_overlap EXCLUDE USING gist
    (equipment_id WITH =, unit WITH =, span WITH &&)
);
INSERT INTO unit_calendar SELECT * FROM calendar_source;

CREATE VIEW calendar_errors AS
  (SELECT * FROM calendar_source EXCEPT ALL SELECT * FROM unit_calendar)
  UNION ALL
  (SELECT * FROM unit_calendar EXCEPT ALL SELECT * FROM calendar_source);

DROP VIEW allocation_errors;
CREATE VIEW allocation_errors AS
SELECT b.id AS booking_id,b.state,b.quantity,b.unit,a.*
FROM bookings b CROSS JOIN LATERAL (
  SELECT count(*) AS allocated,min(unit) AS first_unit FROM booking_units WHERE booking_id=b.id
) a
WHERE CASE WHEN b.state='confirmed'
  THEN a.allocated<>b.quantity OR b.unit IS DISTINCT FROM a.first_unit
  ELSE a.allocated<>0 END;

DROP TRIGGER unit_guard ON booking_units;
DROP FUNCTION guard_unit();
DROP VIEW daily_capacity;
ALTER TABLE booking_units DROP COLUMN equipment_id, DROP COLUMN starts, DROP COLUMN ends;

-- The exclusion constraint on the shared calendar now covers both sources.
DO $$
DECLARE exclusion_name name;
BEGIN
  SELECT conname INTO STRICT exclusion_name FROM pg_constraint
    WHERE conrelid='maintenance_windows'::regclass AND contype='x';
  EXECUTE format('ALTER TABLE maintenance_windows DROP CONSTRAINT %I',exclusion_name);
END $$;

CREATE FUNCTION protect_calendar() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '请通过预约分配或维护计划更改占用日历' USING ERRCODE='23514';
END $$;
CREATE TRIGGER derived_only BEFORE INSERT OR DELETE OR UPDATE OR TRUNCATE ON unit_calendar
FOR EACH STATEMENT WHEN (pg_trigger_depth()=0) EXECUTE FUNCTION protect_calendar();
CREATE TRIGGER prevent_unit_truncate BEFORE TRUNCATE ON booking_units
FOR EACH STATEMENT EXECUTE FUNCTION protect_calendar();
CREATE TRIGGER prevent_window_truncate BEFORE TRUNCATE ON maintenance_windows
FOR EACH STATEMENT EXECUTE FUNCTION protect_calendar();
CREATE TRIGGER fixed_slot BEFORE UPDATE OF equipment_id,starts,ends ON bookings
FOR EACH ROW WHEN ((OLD.equipment_id,OLD.starts,OLD.ends) IS DISTINCT FROM
                   (NEW.equipment_id,NEW.starts,NEW.ends)) EXECUTE FUNCTION protect_calendar();

CREATE FUNCTION sync_calendar() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  eid int;
  period tsrange;
BEGIN
  IF TG_OP<>'INSERT' THEN
    IF TG_TABLE_NAME='booking_units' THEN
      SELECT equipment_id,tsrange(starts,ends,'[)') INTO STRICT eid,period
        FROM bookings WHERE id=OLD.booking_id FOR UPDATE;
    ELSE
      eid:=OLD.equipment_id;
      period:=tsrange(OLD.starts,OLD.ends,'[)');
    END IF;
    DELETE FROM unit_calendar WHERE equipment_id=eid AND unit=OLD.unit AND span=period;
    IF NOT FOUND THEN RAISE EXCEPTION '占用日历缺失，请核对 calendar_errors'; END IF;
  END IF;
  IF TG_OP<>'DELETE' THEN
    IF TG_TABLE_NAME='booking_units' THEN
      SELECT equipment_id,tsrange(starts,ends,'[)') INTO STRICT eid,period
        FROM bookings WHERE id=NEW.booking_id FOR UPDATE;
      IF NEW.unit>(SELECT quantity FROM equipment WHERE id=eid FOR UPDATE) THEN
        RAISE EXCEPTION '机号超出设备台数';
      END IF;
    ELSE
      eid:=NEW.equipment_id;
      period:=tsrange(NEW.starts,NEW.ends,'[)');
    END IF;
    INSERT INTO unit_calendar VALUES(eid,NEW.unit,period);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER sync_unit AFTER INSERT OR UPDATE OR DELETE ON booking_units
FOR EACH ROW EXECUTE FUNCTION sync_calendar();
CREATE TRIGGER sync_window AFTER INSERT OR UPDATE OR DELETE ON maintenance_windows
FOR EACH ROW EXECUTE FUNCTION sync_calendar();

CREATE OR REPLACE FUNCTION guard_quantity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.quantity<OLD.quantity AND EXISTS (
    SELECT FROM unit_calendar WHERE equipment_id=OLD.id AND unit>NEW.quantity AND upper(span)>localtimestamp
  ) THEN RAISE EXCEPTION '待移除的机号仍有排期，请先处理预约'; END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION free_units(eid int, a timestamp, z timestamp, qty int)
RETURNS int[] LANGUAGE sql STABLE AS $$
  SELECT ARRAY(
    SELECT n FROM generate_series(1,(SELECT quantity FROM equipment WHERE id=eid)) n
    WHERE NOT EXISTS (SELECT FROM unit_calendar
      WHERE equipment_id=eid AND unit=n AND span && tsrange(a,z,'[)'))
    ORDER BY n LIMIT qty
  )
$$;

CREATE OR REPLACE FUNCTION guard_window() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE device equipment;
BEGIN
  SELECT * INTO device FROM equipment WHERE id=NEW.equipment_id FOR UPDATE;
  IF NOT FOUND OR NEW.unit>device.quantity OR device.state<>'online' THEN
    RAISE EXCEPTION '请选择开放设备的有效机号';
  END IF;
  IF NEW.starts<=clock_timestamp()::timestamp OR NEW.starts::date>=current_date+14 THEN
    RAISE EXCEPTION '维护须安排在未来 14 天内';
  END IF;
  RETURN NEW;
END $$;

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
  INSERT INTO booking_units(booking_id, unit)
    SELECT result.id, u FROM unnest(assigned) AS u;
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
        INSERT INTO booking_units(booking_id, unit)
          SELECT candidate.id, u FROM unnest(assigned) AS u;
      END IF;
    END IF;
  END LOOP;
END $$;

CREATE VIEW daily_capacity AS
WITH horizon AS (
  SELECT greatest(current_date+time '08:00',date_trunc('hour',localtimestamp)+interval '1 hour') AS cutoff
), usage AS (
  SELECT equipment_id,starts::date AS day,quantity*extract(epoch FROM ends-greatest(starts,cutoff))/3600 AS booked,0 AS service
  FROM bookings CROSS JOIN horizon WHERE state='confirmed' AND starts>=current_date AND starts<current_date+14 AND ends>cutoff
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
