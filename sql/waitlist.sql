-- Only live requests compete. A preceding overlap may still be skipped by
-- promote_waiting when the whole order does not fit or eligibility changes.
CREATE VIEW waitlist_progress AS
SELECT b.id AS booking_id,
  (SELECT count(*)::int FROM bookings p
    WHERE p.equipment_id = b.equipment_id AND p.state = 'waiting' AND p.id < b.id
      AND p.starts > localtimestamp AND p.starts < b.ends AND p.ends > b.starts) AS earlier,
  cardinality(free_units(b.equipment_id,b.starts,b.ends,NULL)) AS available,
  remaining_hours(b.equipment_id,d.department_id,b.starts::date) AS remaining,
  can_access(b.user_id,b.equipment_id) AND qualified(b.user_id,b.equipment_id,b.starts::date)
    AS eligible
FROM bookings b JOIN booking_departments d ON d.booking_id = b.id
WHERE b.state = 'waiting' AND b.starts > localtimestamp;

-- Check intent inside the same critical section as promotion. A stale
-- "leave queue" click must never release a newly confirmed assignment.
CREATE PROCEDURE cancel_booking(actor int, bid int, expected_state text)
LANGUAGE plpgsql AS $$
DECLARE
  original bookings;
BEGIN
  PERFORM FROM equipment e JOIN bookings b ON e.id = b.equipment_id
    WHERE b.id = bid FOR UPDATE OF e;
  SELECT * INTO original FROM bookings WHERE id = bid FOR UPDATE;
  IF NOT FOUND OR (original.user_id IS DISTINCT FROM actor AND NOT EXISTS (
    SELECT FROM users WHERE id = actor AND admin
  )) THEN
    RAISE EXCEPTION '无权操作此预约' USING ERRCODE = '42501';
  END IF;
  IF expected_state IS NOT NULL AND original.state <> expected_state THEN
    IF expected_state = 'waiting' AND original.state = 'confirmed' THEN
      RAISE EXCEPTION '候补已转正，已保留正式预约。如需取消，请重新确认。';
    END IF;
    RAISE EXCEPTION '预约状态已变化，请核对最新记录';
  END IF;
  IF original.state NOT IN ('confirmed','waiting') OR original.starts <= clock_timestamp()::timestamp THEN
    RAISE EXCEPTION '只能取消尚未开始的预约或候补';
  END IF;
  DELETE FROM booking_units WHERE booking_id = bid;
  UPDATE bookings SET state = 'cancelled' WHERE id = bid;
  IF original.state = 'confirmed' THEN
    CALL promote_waiting(original.equipment_id);
  END IF;
END $$;

-- Existing SQL clients explicitly cancelling either state remain compatible.
CREATE OR REPLACE PROCEDURE cancel_booking(actor int, bid int)
LANGUAGE plpgsql AS $$
BEGIN
  CALL cancel_booking(actor, bid, NULL::text);
END $$;
