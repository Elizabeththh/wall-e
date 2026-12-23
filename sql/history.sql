LOCK TABLE bookings IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE booking_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id int NOT NULL REFERENCES bookings,
  state text NOT NULL CHECK (state IN ('waiting','confirmed','invalid','cancelled')),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  baseline boolean NOT NULL DEFAULT false
);
CREATE INDEX booking_event_order ON booking_events(booking_id,id);

INSERT INTO booking_events(booking_id,state,baseline)
SELECT id,state,true FROM bookings;

CREATE FUNCTION record_booking_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.state NOT IN ('waiting','confirmed') THEN
      RAISE EXCEPTION '预约初始状态非法' USING ERRCODE='23514';
    END IF;
  ELSE
    IF NEW.state=OLD.state THEN RETURN NULL; END IF;
    IF NOT ((OLD.state='waiting' AND NEW.state IN ('confirmed','invalid','cancelled'))
        OR (OLD.state='confirmed' AND NEW.state='cancelled')) THEN
      RAISE EXCEPTION '预约状态不可从 % 变为 %', OLD.state, NEW.state USING ERRCODE='23514';
    END IF;
  END IF;
  INSERT INTO booking_events(booking_id,state) VALUES (NEW.id,NEW.state);
  RETURN NULL;
END $$;

CREATE TRIGGER booking_state_history AFTER INSERT OR UPDATE OF state ON bookings
FOR EACH ROW EXECUTE FUNCTION record_booking_state();

CREATE VIEW booking_timeline AS
SELECT id, booking_id, recorded_at, baseline,
  lag(state) OVER (PARTITION BY booking_id ORDER BY id) AS previous_state, state
FROM booking_events;
