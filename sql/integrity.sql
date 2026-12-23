-- A booking and its allocations are written in separate statements.
LOCK TABLE bookings, booking_units IN SHARE ROW EXCLUSIVE MODE;

CREATE VIEW allocation_errors AS
SELECT b.id AS booking_id, b.state, b.quantity, b.unit, a.*
FROM bookings b CROSS JOIN LATERAL (
  SELECT count(*) AS allocated, min(u.unit) AS first_unit,
    count(*) FILTER (WHERE (u.equipment_id,u.starts,u.ends)
                         <> (b.equipment_id,b.starts,b.ends)) AS mismatched
  FROM booking_units u WHERE u.booking_id=b.id
) a
WHERE a.mismatched>0 OR CASE WHEN b.state='confirmed'
  THEN a.allocated<>b.quantity OR b.unit IS DISTINCT FROM a.first_unit
  ELSE a.allocated<>0 END;

CREATE FUNCTION check_allocation(bid int) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM FROM bookings WHERE id=bid FOR UPDATE;
  IF EXISTS (SELECT FROM allocation_errors WHERE booking_id=bid) THEN
    RAISE EXCEPTION '预约 % 的机号明细与预约单不一致', bid USING ERRCODE='23514';
  END IF;
END $$;

DO $$
DECLARE bad_id int;
BEGIN
  SELECT booking_id INTO bad_id FROM allocation_errors LIMIT 1;
  IF FOUND THEN PERFORM check_allocation(bad_id); END IF;
END $$;

CREATE FUNCTION verify_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME='bookings' THEN
    PERFORM check_allocation(NEW.id);
  ELSE
    IF TG_OP='DELETE' OR (TG_OP='UPDATE' AND OLD.booking_id<>NEW.booking_id) THEN
      PERFORM check_allocation(OLD.booking_id);
    END IF;
    IF TG_OP<>'DELETE' THEN PERFORM check_allocation(NEW.booking_id); END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER booking_allocation
AFTER INSERT OR UPDATE ON bookings DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION verify_allocation();

CREATE CONSTRAINT TRIGGER unit_allocation
AFTER INSERT OR UPDATE OR DELETE ON booking_units DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION verify_allocation();
