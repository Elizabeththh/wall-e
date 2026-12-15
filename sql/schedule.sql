CREATE FUNCTION eligible(uid int, required_level int, day date)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT FROM applications
    WHERE user_id=uid AND decision='approved' AND level>=required_level AND valid_until>=day)
  AND NOT EXISTS (SELECT FROM violations v JOIN bookings b ON b.id=v.booking_id
    WHERE b.user_id=uid AND v.revoked_at IS NULL AND v.blocked_until>now())
$$;

CREATE FUNCTION occupied(eid int, a timestamp, z timestamp)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT FROM bookings WHERE equipment_id=eid AND state='confirmed'
    AND tsrange(starts,ends,'[)') && tsrange(a,z,'[)'))
$$;

CREATE FUNCTION reserve(uid int, eid int, a timestamp, z timestamp, note text, queue boolean)
RETURNS bookings LANGUAGE plpgsql AS $$
DECLARE
  device equipment;
  result bookings;
  conflict boolean;
BEGIN
  SELECT * INTO device FROM equipment WHERE id=eid FOR UPDATE;
  IF NOT FOUND OR device.state<>'online' THEN RAISE EXCEPTION '设备不可预约'; END IF;
  IF a<=clock_timestamp()::timestamp OR a::date>=current_date+14 OR a>=z OR a::date<>z::date
    OR a::time<'08:00' OR z::time>'22:00' OR a<>date_trunc('hour',a) OR z<>date_trunc('hour',z)
    THEN RAISE EXCEPTION '请选择未来 14 天内开放时段的整点时间'; END IF;
  PERFORM FROM users WHERE id=uid FOR UPDATE;
  IF NOT eligible(uid,device.level,a::date) THEN
    RAISE EXCEPTION '操作证等级不足、已过期或处于停权期';
  END IF;
  conflict := occupied(eid,a,z);
  IF conflict AND NOT queue THEN RAISE EXCEPTION '时段已占用，可选择加入候补'; END IF;
  INSERT INTO bookings(user_id,equipment_id,starts,ends,purpose,state)
    VALUES(uid,eid,a,z,note,CASE WHEN conflict THEN 'waiting' ELSE 'confirmed' END)
    RETURNING * INTO result;
  RETURN result;
END $$;

CREATE PROCEDURE cancel_booking(actor int, bid int)
LANGUAGE plpgsql AS $$
DECLARE
  device equipment;
  original bookings;
  candidate bookings;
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

  PERFORM FROM users WHERE id IN (
    SELECT user_id FROM bookings WHERE equipment_id=device.id AND state='waiting'
      AND starts<original.ends AND ends>original.starts
  ) ORDER BY id FOR UPDATE;
  FOR candidate IN SELECT * FROM bookings WHERE equipment_id=device.id AND state='waiting'
    AND starts<original.ends AND ends>original.starts ORDER BY id FOR UPDATE
  LOOP
    IF candidate.starts<=clock_timestamp()::timestamp THEN CONTINUE; END IF;
    IF NOT eligible(candidate.user_id,device.level,candidate.starts::date) THEN
      UPDATE bookings SET state='invalid' WHERE id=candidate.id;
    ELSIF NOT occupied(device.id,candidate.starts,candidate.ends) THEN
      UPDATE bookings SET state='confirmed' WHERE id=candidate.id;
    END IF;
  END LOOP;
END $$;
