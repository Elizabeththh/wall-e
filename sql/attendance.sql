-- Only confirmations made after installation participate in attendance.
CREATE TABLE attendance (
  booking_id int PRIMARY KEY REFERENCES bookings,
  checked_at timestamptz
);

CREATE FUNCTION enroll_attendance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.state='confirmed' AND (TG_OP='INSERT' OR OLD.state='waiting') THEN
    INSERT INTO attendance(booking_id) VALUES (NEW.id);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER enroll_attendance AFTER INSERT OR UPDATE OF state ON bookings
FOR EACH ROW EXECUTE FUNCTION enroll_attendance();

CREATE FUNCTION attendance_status(starts timestamp, checked_at timestamptz, moment timestamp)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN checked_at IS NOT NULL THEN 'present'
              WHEN moment<starts THEN 'upcoming'
              WHEN moment<starts+interval '15 minutes' THEN 'open'
              ELSE 'missed' END
$$;

CREATE FUNCTION attendance_clock() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$
  SELECT clock_timestamp()
$$;

CREATE VIEW attendance_records AS
SELECT b.id AS booking_id,a.checked_at,
  attendance_status(b.starts,a.checked_at,attendance_clock() AT TIME ZONE 'Asia/Shanghai') AS attendance
FROM attendance a JOIN bookings b ON b.id=a.booking_id WHERE b.state='confirmed';

CREATE FUNCTION guard_attendance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE b bookings;
BEGIN
  SELECT * INTO b FROM bookings WHERE id=NEW.booking_id FOR UPDATE;
  IF NOT FOUND OR b.state<>'confirmed' THEN RAISE EXCEPTION '仅正式预约可以签到'; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.checked_at IS NOT NULL THEN RAISE EXCEPTION '不能预填签到时间'; END IF;
    RETURN NEW;
  END IF;
  IF OLD.booking_id<>NEW.booking_id OR OLD.checked_at IS NOT NULL OR NEW.checked_at IS NULL THEN
    RAISE EXCEPTION '签到记录不可修改';
  END IF;
  NEW.checked_at:=attendance_clock();
  IF attendance_status(b.starts,NULL,NEW.checked_at AT TIME ZONE 'Asia/Shanghai')<>'open' THEN
    RAISE EXCEPTION '仅可在预约开始后的前 15 分钟签到';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_attendance BEFORE INSERT OR UPDATE ON attendance
FOR EACH ROW EXECUTE FUNCTION guard_attendance();

CREATE PROCEDURE check_in(actor int,bid int) LANGUAGE plpgsql AS $$
BEGIN
  PERFORM FROM bookings WHERE id=bid AND user_id=actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '无权签到' USING ERRCODE='42501'; END IF;
  UPDATE attendance SET checked_at=clock_timestamp() WHERE booking_id=bid AND checked_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION '已签到或该预约无需签到'; END IF;
END $$;

CREATE VIEW department_usage AS
WITH totals AS (
  SELECT u.department_id,count(*)::int AS bookings,
    sum(b.quantity*extract(epoch FROM b.ends-b.starts)/3600)::int AS hours,
    count(*) FILTER (WHERE a.attendance='present')::int AS present,
    count(*) FILTER (WHERE a.attendance='missed')::int AS missed
  FROM bookings b JOIN users u ON u.id=b.user_id
  LEFT JOIN attendance_records a ON a.booking_id=b.id
  WHERE b.state='confirmed' AND b.starts>=current_date-29 AND b.starts<=localtimestamp
  GROUP BY u.department_id
)
SELECT d.id,d.name,coalesce(t.bookings,0) AS bookings,coalesce(t.hours,0) AS hours,
  coalesce(t.present,0) AS present,coalesce(t.missed,0) AS missed,
  round(100.0*t.present/nullif(t.present+t.missed,0),1) AS attendance_rate
FROM departments d LEFT JOIN totals t ON t.department_id=d.id;
