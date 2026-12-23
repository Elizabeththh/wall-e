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

DROP FUNCTION IF EXISTS reserve(int, int, timestamp, timestamp, text, boolean);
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
