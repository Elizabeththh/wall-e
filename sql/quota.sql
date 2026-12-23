LOCK TABLE bookings IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE booking_departments (
  booking_id int PRIMARY KEY REFERENCES bookings,
  department_id int NOT NULL REFERENCES departments
);
INSERT INTO booking_departments SELECT b.id,u.department_id FROM bookings b JOIN users u ON u.id=b.user_id;

CREATE TABLE quota_days (
  equipment_id int REFERENCES equipment,
  department_id int REFERENCES departments,
  day date,
  hour_limit int CHECK (hour_limit BETWEEN 0 AND 1386),
  used int NOT NULL DEFAULT 0 CHECK (used>=0),
  PRIMARY KEY (equipment_id,department_id,day),
  CONSTRAINT within_quota CHECK (used<=hour_limit)
);

CREATE VIEW quota_totals AS
SELECT b.equipment_id,d.department_id,b.starts::date AS day,
  sum(b.quantity*extract(epoch FROM b.ends-b.starts)/3600)::int AS used
FROM bookings b JOIN booking_departments d ON d.booking_id=b.id
WHERE b.state='confirmed' GROUP BY 1,2,3;

INSERT INTO quota_days(equipment_id,department_id,day,used) SELECT * FROM quota_totals;
CREATE VIEW quota_errors AS
SELECT equipment_id,department_id,day,q.used AS recorded,t.used AS expected
FROM quota_days q FULL JOIN quota_totals t USING(equipment_id,department_id,day)
WHERE coalesce(q.used,0)<>coalesce(t.used,0);

CREATE FUNCTION charge_hours() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  dept int;
  delta int;
BEGIN
  IF TG_OP='INSERT' THEN
    INSERT INTO booking_departments SELECT NEW.id,department_id FROM users WHERE id=NEW.user_id
      RETURNING department_id INTO STRICT dept;
  ELSE
    IF NEW.user_id<>OLD.user_id THEN RAISE EXCEPTION '预约不可转让'; END IF;
    SELECT department_id INTO STRICT dept FROM booking_departments WHERE booking_id=NEW.id;
  END IF;
  delta := (CASE WHEN NEW.state='confirmed' THEN NEW.quantity ELSE 0 END
          - CASE WHEN OLD.state='confirmed' THEN OLD.quantity ELSE 0 END)
          * extract(epoch FROM NEW.ends-NEW.starts)/3600;
  IF delta>0 THEN
    INSERT INTO quota_days(equipment_id,department_id,day,used)
      VALUES(NEW.equipment_id,dept,NEW.starts::date,delta)
    ON CONFLICT(equipment_id,department_id,day) DO UPDATE SET used=quota_days.used+excluded.used;
  ELSIF delta<0 THEN
    UPDATE quota_days SET used=used+delta
      WHERE equipment_id=NEW.equipment_id AND department_id=dept AND day=NEW.starts::date;
    IF NOT FOUND THEN RAISE EXCEPTION '机时账目缺失'; END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER charge_hours AFTER INSERT OR UPDATE OF state,quantity,user_id ON bookings
FOR EACH ROW EXECUTE FUNCTION charge_hours();

CREATE FUNCTION remaining_hours(eid int, dept int, target date)
RETURNS int LANGUAGE sql STABLE AS $$
  SELECT hour_limit-used FROM quota_days
    WHERE equipment_id=eid AND department_id=dept AND day=target
$$;

CREATE PROCEDURE set_quota(eid int,dept int,target date,hours int)
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM FROM equipment WHERE id=eid FOR UPDATE;
  IF NOT FOUND OR target<current_date OR target>=current_date+14 THEN
    RAISE EXCEPTION '请选择有效设备及预约窗口内的日期';
  END IF;
  INSERT INTO quota_days(equipment_id,department_id,day,hour_limit)
    VALUES(eid,dept,target,hours)
    ON CONFLICT(equipment_id,department_id,day) DO UPDATE SET hour_limit=excluded.hour_limit;
  CALL promote_waiting(eid);
END $$;

CREATE FUNCTION audit_quota() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.hour_limit IS DISTINCT FROM OLD.hour_limit THEN
    INSERT INTO audit_log(actor_id,entity,object_id,operation,before_data,after_data)
    VALUES (nullif(current_setting('walle.actor',true),'')::int,'quota_days',NEW.equipment_id,
      TG_OP,to_jsonb(OLD),to_jsonb(NEW));
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER quota_audit AFTER INSERT OR UPDATE OF hour_limit ON quota_days
FOR EACH ROW EXECUTE FUNCTION audit_quota();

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
      IF remaining_hours(eid,(SELECT department_id FROM booking_departments WHERE booking_id=candidate.id),
           candidate.starts::date) < candidate.quantity*extract(epoch FROM candidate.ends-candidate.starts)/3600
      THEN CONTINUE; END IF;
      assigned := free_units(eid, candidate.starts, candidate.ends, candidate.quantity);
      IF COALESCE(array_length(assigned, 1), 0) = candidate.quantity THEN
        UPDATE bookings SET state = 'confirmed', unit = assigned[1] WHERE id = candidate.id;
        INSERT INTO booking_units(booking_id, unit)
          SELECT candidate.id, u FROM unnest(assigned) AS u;
      END IF;
    END IF;
  END LOOP;
END $$;
