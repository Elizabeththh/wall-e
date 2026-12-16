CREATE OR REPLACE FUNCTION eligible(uid int, required_level int, day date)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT FROM applications
    WHERE user_id=uid AND decision='approved' AND level>=required_level AND valid_until>=day)
  AND NOT EXISTS (SELECT FROM violations v JOIN bookings b ON b.id=v.booking_id
    WHERE b.user_id=uid AND v.revoked_at IS NULL AND v.blocked_until>now())
$$;

CREATE FUNCTION can_access(uid int,eid int)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT FROM users u JOIN equipment_access a ON a.department_id=u.department_id
    WHERE u.id=uid AND a.equipment_id=eid)
$$;

CREATE FUNCTION free_unit(eid int, a timestamp, z timestamp)
RETURNS int LANGUAGE sql STABLE AS $$
  SELECT n FROM generate_series(1,(SELECT quantity FROM equipment WHERE id=eid)) AS n
  WHERE NOT EXISTS (SELECT FROM bookings WHERE equipment_id=eid AND state='confirmed'
    AND unit=n AND tsrange(starts,ends,'[)') && tsrange(a,z,'[)'))
  ORDER BY n LIMIT 1
$$;

CREATE OR REPLACE FUNCTION occupied(eid int, a timestamp, z timestamp)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT free_unit(eid,a,z) IS NULL
$$;

CREATE OR REPLACE FUNCTION reserve(uid int, eid int, a timestamp, z timestamp, note text, queue boolean)
RETURNS bookings LANGUAGE plpgsql AS $$
DECLARE
  device equipment;
  result bookings;
  assigned int;
BEGIN
  SELECT * INTO device FROM equipment WHERE id=eid FOR UPDATE;
  IF NOT FOUND OR NOT can_access(uid,eid) THEN
    RAISE EXCEPTION '当前院系无权预约该设备' USING ERRCODE='42501';
  END IF;
  IF device.state<>'online' THEN RAISE EXCEPTION '设备不可预约'; END IF;
  IF a<=clock_timestamp()::timestamp OR a::date>=current_date+14 OR a>=z OR a::date<>z::date
    OR a::time<'08:00' OR z::time>'22:00' OR a<>date_trunc('hour',a) OR z<>date_trunc('hour',z)
    THEN RAISE EXCEPTION '请选择未来 14 天内开放时段的整点时间'; END IF;
  PERFORM FROM users WHERE id=uid FOR UPDATE;
  IF NOT eligible(uid,device.level,a::date) THEN
    RAISE EXCEPTION '操作证等级不足、已过期或处于停权期';
  END IF;
  assigned := free_unit(eid,a,z);
  IF assigned IS NULL AND NOT queue THEN RAISE EXCEPTION '时段已占用，可选择加入候补'; END IF;
  INSERT INTO bookings(user_id,equipment_id,starts,ends,purpose,unit,state)
    VALUES(uid,eid,a,z,note,assigned,CASE WHEN assigned IS NULL THEN 'waiting' ELSE 'confirmed' END)
    RETURNING * INTO result;
  RETURN result;
END $$;

CREATE PROCEDURE promote_waiting(eid int)
LANGUAGE plpgsql AS $$
DECLARE
  device equipment;
  candidate bookings;
  assigned int;
BEGIN
  SELECT * INTO device FROM equipment WHERE id=eid FOR UPDATE;
  IF NOT FOUND OR device.state<>'online' THEN RETURN; END IF;
  PERFORM FROM users WHERE id IN (
    SELECT user_id FROM bookings WHERE equipment_id=device.id AND state='waiting'
      AND starts>localtimestamp
  ) ORDER BY id FOR UPDATE;
  FOR candidate IN SELECT * FROM bookings WHERE equipment_id=device.id AND state='waiting'
    AND starts>localtimestamp ORDER BY id FOR UPDATE
  LOOP
    IF candidate.starts<=clock_timestamp()::timestamp THEN CONTINUE; END IF;
    IF NOT can_access(candidate.user_id,eid) OR NOT eligible(candidate.user_id,device.level,candidate.starts::date) THEN
      UPDATE bookings SET state='invalid' WHERE id=candidate.id;
    ELSE
      assigned := free_unit(eid,candidate.starts,candidate.ends);
      IF assigned IS NOT NULL THEN
        UPDATE bookings SET state='confirmed',unit=assigned WHERE id=candidate.id;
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
  SELECT e.* INTO device FROM equipment e JOIN bookings b ON e.id=b.equipment_id
    WHERE b.id=bid FOR UPDATE OF e;
  SELECT * INTO original FROM bookings WHERE id=bid FOR UPDATE;
  IF NOT FOUND OR (original.user_id<>actor AND NOT EXISTS (
    SELECT FROM users WHERE id=actor AND admin)) THEN
    RAISE EXCEPTION '无权操作此预约' USING ERRCODE='42501';
  END IF;
  IF original.state NOT IN ('confirmed','waiting') OR original.starts<=clock_timestamp()::timestamp THEN
    RAISE EXCEPTION '只能取消尚未开始的预约或候补';
  END IF;
  UPDATE bookings SET state='cancelled' WHERE id=bid;
  IF original.state='waiting' THEN RETURN; END IF;

  CALL promote_waiting(device.id);
END $$;

DO $$
DECLARE eid int;
BEGIN
  FOR eid IN SELECT DISTINCT equipment_id FROM bookings WHERE state='waiting' LOOP
    CALL promote_waiting(eid);
  END LOOP;
END $$;
