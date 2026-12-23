-- Cross-check the range query independently, using only the source tables.
WITH requests AS (
  SELECT e.id,e.quantity,
         current_date+d+make_time(h,0,0) AS a,
         current_date+d+make_time(z,0,0) AS b
  FROM equipment e CROSS JOIN generate_series(0,13) d
    CROSS JOIN generate_series(8,21) h
    CROSS JOIN LATERAL generate_series(h+1,22) z
), source AS MATERIALIZED (
  SELECT b.equipment_id,u.unit,b.starts,b.ends
  FROM bookings b JOIN booking_units u ON u.booking_id=b.id
  WHERE b.state='confirmed' AND b.starts>=current_date AND b.starts<current_date+14
  UNION ALL
  SELECT equipment_id,unit,starts,ends FROM maintenance_windows
  WHERE starts>=current_date AND starts<current_date+14
), results AS MATERIALIZED (
  SELECT r.*, free_units(id,a,b,quantity) AS actual, ARRAY(
    SELECT n FROM generate_series(1,r.quantity) n
    WHERE NOT EXISTS (
      SELECT FROM source s WHERE s.equipment_id=r.id AND s.unit=n
        AND s.starts<r.b AND r.a<s.ends
    ) ORDER BY n
  ) AS expected
  FROM requests r
)
SELECT count(*)::int AS intervals,
       count(*) FILTER (WHERE actual<>expected)::int AS wrong_units,
       (SELECT count(*)::int FROM allocation_errors) AS allocation_errors,
       (SELECT count(*)::int FROM accounting_errors) AS accounting_errors,
       (SELECT count(*)::int FROM calendar_errors) AS calendar_errors,
       (SELECT count(*)::int FROM bookings b WHERE b.state IS DISTINCT FROM
          (SELECT state FROM booking_events WHERE booking_id=b.id ORDER BY id DESC LIMIT 1)
       ) AS history_errors
FROM results;
