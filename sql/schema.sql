SET LOCAL TIME ZONE 'Asia/Shanghai';
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;

CREATE TABLE users (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account varchar(32) NOT NULL UNIQUE,
  name varchar(40) NOT NULL,
  password_hash text NOT NULL,
  admin boolean NOT NULL DEFAULT false
);

CREATE TABLE sessions (
  digest text PRIMARY KEY,
  user_id int NOT NULL REFERENCES users,
  expires_at timestamptz NOT NULL
);

CREATE TABLE equipment (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name varchar(60) NOT NULL CHECK (trim(name) <> ''),
  model varchar(60) NOT NULL,
  room varchar(50) NOT NULL,
  category varchar(30) NOT NULL,
  specs varchar(500) NOT NULL,
  level int NOT NULL CHECK (level BETWEEN 1 AND 3),
  state text NOT NULL CHECK (state IN ('online','maintenance','offline'))
);

CREATE TABLE applications (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id int NOT NULL REFERENCES users,
  level int NOT NULL CHECK (level BETWEEN 1 AND 3),
  proof varchar(300) NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewer int REFERENCES users,
  reviewed_at timestamptz,
  decision text CHECK (decision IN ('approved','rejected')),
  feedback varchar(200),
  valid_until date,
  CHECK (reviewer <> user_id),
  CHECK ((decision IS NULL) = (reviewer IS NULL)
     AND (decision IS NULL) = (reviewed_at IS NULL)
     AND (decision IS NOT DISTINCT FROM 'approved') = (valid_until IS NOT NULL))
);
CREATE UNIQUE INDEX one_pending ON applications(user_id) WHERE decision IS NULL;
CREATE INDEX certificates ON applications(user_id, valid_until) WHERE decision='approved';

CREATE TABLE bookings (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  equipment_id int NOT NULL REFERENCES equipment,
  user_id int NOT NULL REFERENCES users,
  starts timestamp NOT NULL,
  ends timestamp NOT NULL,
  purpose varchar(200) NOT NULL CHECK (trim(purpose) <> ''),
  state text NOT NULL CHECK (state IN ('confirmed','waiting','cancelled','invalid')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (starts < ends AND starts::date = ends::date AND starts::time >= '08:00'
    AND ends::time <= '22:00' AND date_trunc('hour', starts)=starts AND date_trunc('hour', ends)=ends),
  CONSTRAINT no_overlap EXCLUDE USING gist
    (equipment_id WITH =, tsrange(starts,ends,'[)') WITH &&) WHERE (state='confirmed')
);
CREATE INDEX equipment_day ON bookings(equipment_id,starts) WHERE state='confirmed';
CREATE INDEX user_history ON bookings(user_id,id DESC);
CREATE INDEX waiting_order ON bookings(equipment_id,id) WHERE state='waiting';
ALTER TABLE bookings ADD CONSTRAINT no_self_overlap EXCLUDE USING gist
  (equipment_id WITH =, user_id WITH =, tsrange(starts,ends,'[)') WITH &&)
  WHERE (state IN ('confirmed','waiting'));

CREATE TABLE violations (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id int NOT NULL REFERENCES bookings,
  reason varchar(200) NOT NULL CHECK (trim(reason) <> ''),
  issued_by int NOT NULL REFERENCES users,
  issued_at timestamptz NOT NULL DEFAULT now(),
  blocked_until timestamptz NOT NULL,
  revoked_by int REFERENCES users,
  revoked_at timestamptz,
  CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);
CREATE UNIQUE INDEX active_case ON violations(booking_id) WHERE revoked_at IS NULL;

CREATE VIEW schedule AS
SELECT b.*,
  CASE WHEN state='waiting' AND starts<=localtimestamp THEN 'expired'
       WHEN state='confirmed' AND ends<=localtimestamp THEN 'completed'
       WHEN state='confirmed' AND starts<=localtimestamp THEN 'running'
       ELSE state END AS status
FROM bookings b;

CREATE FUNCTION guard_equipment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.state <> 'online' OR NEW.level > OLD.level) AND EXISTS (
    SELECT FROM bookings WHERE equipment_id=OLD.id AND state IN ('waiting','confirmed')
    AND ends>localtimestamp AND (state='confirmed' OR starts>localtimestamp)
  ) THEN
    RAISE EXCEPTION '该设备还有未结束的排期，请先处理预约或等待结束';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER equipment_guard BEFORE UPDATE OF level,state ON equipment
FOR EACH ROW EXECUTE FUNCTION guard_equipment();
