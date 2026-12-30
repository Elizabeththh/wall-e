-- Each row represents a possible start time, not an independent inventory item.
-- Build per-unit free ranges once, then test the entire requested interval.
CREATE FUNCTION plan_slots(uid int, eid int, duration int, qty int)
RETURNS TABLE(day date, start_hour int, available int, status text)
LANGUAGE sql STABLE AS $$
  WITH days AS MATERIALIZED (
    SELECT current_date + d AS day,
      qualified(uid, eid, current_date + d) AS eligible,
      remaining_hours(eid, u.department_id, current_date + d) AS remaining
    FROM users u JOIN equipment e ON e.id = eid
    CROSS JOIN generate_series(0, 13) d
    WHERE u.id = uid AND NOT u.admin AND can_access(uid, eid) AND e.state = 'online'
      AND duration BETWEEN 1 AND 14 AND qty BETWEEN 1 AND e.quantity
  ), gaps AS MATERIALIZED (
    SELECT g.day, g.gaps FROM unit_gaps g JOIN days d ON d.day = g.day
    WHERE g.equipment_id = eid
  ), slots AS (
    SELECT d.day, h, d.eligible, d.remaining,
      tsrange(d.day + make_time(h,0,0), d.day + make_time(h + duration,0,0), '[)') AS span
    FROM days d CROSS JOIN generate_series(8, 22 - duration) h
  ), capacity AS (
    SELECT s.day, s.h, count(*) FILTER (WHERE g.gaps @> s.span)::int AS free
    FROM slots s JOIN gaps g ON g.day = s.day GROUP BY s.day, s.h
  )
  SELECT s.day, s.h, c.free,
    CASE WHEN lower(s.span) <= localtimestamp THEN 'past'
         WHEN NOT s.eligible THEN 'ineligible'
         WHEN EXISTS (SELECT FROM bookings b WHERE b.user_id = uid AND b.equipment_id = eid
           AND b.state IN ('waiting','confirmed') AND tsrange(b.starts,b.ends,'[)') && s.span)
           THEN 'mine'
         WHEN s.remaining < qty * duration THEN 'quota'
         WHEN c.free < qty THEN 'insufficient'
         ELSE 'open' END
  FROM slots s JOIN capacity c USING(day,h)
  ORDER BY s.day, s.h
$$;

-- Only events written by the current cancellation transaction are counted.
CREATE INDEX audit_promotions ON audit_log(transaction_id)
WHERE entity = 'bookings' AND before_data->>'state' = 'waiting'
  AND after_data->>'state' = 'confirmed';

CREATE VIEW current_promotions AS
SELECT count(*)::int AS promoted FROM audit_log
WHERE transaction_id = pg_current_xact_id_if_assigned()
  AND entity = 'bookings' AND before_data->>'state' = 'waiting'
  AND after_data->>'state' = 'confirmed';
