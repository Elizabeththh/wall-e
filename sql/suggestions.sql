CREATE VIEW unit_gaps AS
SELECT e.id AS equipment_id,n AS unit,current_date+d AS day,
  tsmultirange(tsrange(current_date+d+time '08:00',current_date+d+time '22:00'))
  - coalesce((SELECT range_agg(c.span) FROM unit_calendar c
      WHERE c.equipment_id=e.id AND c.unit=n AND c.span &&
        tsrange(current_date+d+time '08:00',current_date+d+time '22:00')),
    '{}'::tsmultirange) AS gaps
FROM equipment e CROSS JOIN generate_series(1,e.quantity) n
CROSS JOIN generate_series(0,13) d WHERE e.state='online';

CREATE FUNCTION suggest_slots(uid int,eid int,target date,preferred int,duration int,qty int)
RETURNS TABLE(start_hour int,end_hour int,units int[]) LANGUAGE sql STABLE AS $$
  WITH available AS MATERIALIZED (
    SELECT g.unit,g.gaps FROM unit_gaps g JOIN users u ON u.id=uid
    WHERE g.equipment_id=eid AND g.day=target AND can_access(uid,eid)
      AND qualified(uid,eid,target) AND qty BETWEEN 1 AND 99 AND duration BETWEEN 1 AND 14
      AND coalesce(remaining_hours(eid,u.department_id,target),1386)>=qty*duration
  ), candidates AS (
    SELECT h,tsrange(target+make_time(h,0,0),target+make_time(h+duration,0,0)) AS slot
    FROM generate_series(8,22-duration) h WHERE h<>preferred
  )
  SELECT h,h+duration,(array_agg(a.unit ORDER BY a.unit))[1:qty]
  FROM candidates c JOIN available a ON a.gaps @> c.slot
  WHERE lower(c.slot)>localtimestamp AND NOT EXISTS (
    SELECT FROM bookings b WHERE b.user_id=uid AND b.equipment_id=eid
      AND b.state IN ('waiting','confirmed') AND tsrange(b.starts,b.ends,'[)') && c.slot)
  GROUP BY h HAVING count(*)>=qty ORDER BY abs(h-preferred),h LIMIT 3
$$;
