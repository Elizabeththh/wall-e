CREATE FUNCTION protect_events() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' OR pg_trigger_depth() = 1 THEN
    RAISE EXCEPTION '预约事件只能随主单状态变化追加' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER protect_events BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON booking_events
FOR EACH STATEMENT EXECUTE FUNCTION protect_events();

-- A baseline captures an existing order at upgrade time, including terminal states.
CREATE VIEW history_errors AS
WITH steps AS (
  SELECT *, lead(id) OVER (PARTITION BY booking_id ORDER BY id) AS next_id
  FROM booking_timeline
)
SELECT DISTINCT b.id AS booking_id
FROM bookings b LEFT JOIN steps s ON s.booking_id=b.id
WHERE (s.next_id IS NULL AND s.state IS DISTINCT FROM b.state)
  OR CASE WHEN s.previous_state IS NULL THEN NOT s.baseline AND s.state NOT IN ('waiting','confirmed')
          WHEN s.baseline THEN true
          WHEN s.previous_state='waiting' THEN s.state NOT IN ('confirmed','invalid','cancelled')
          WHEN s.previous_state='confirmed' THEN s.state<>'cancelled'
          ELSE true END;
