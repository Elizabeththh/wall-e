CREATE MATERIALIZED VIEW monthly_usage AS
SELECT date_trunc('month',b.starts)::date AS month,d.department_id,b.equipment_id,
  count(*)::int AS bookings,
  sum(b.quantity*extract(epoch FROM b.ends-b.starts)/3600)::bigint AS hours,
  current_date-1 AS through_day,statement_timestamp() AS refreshed_at
FROM bookings b JOIN booking_departments d ON d.booking_id=b.id
WHERE b.state='confirmed' AND b.ends<current_date
GROUP BY 1,2,3;
CREATE UNIQUE INDEX monthly_key ON monthly_usage(month,department_id,equipment_id);

CREATE VIEW monthly_ranking AS
SELECT m.*,dense_rank() OVER (PARTITION BY month,department_id ORDER BY hours DESC) AS position,
  round(100.0*hours/sum(hours) OVER (PARTITION BY month,department_id),1) AS percent
FROM monthly_usage m;
