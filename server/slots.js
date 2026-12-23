export const slotsQuery = `SELECT b.equipment_id,bu.unit,extract(hour from b.starts)::int AS start,
     extract(hour from b.ends)::int AS end,b.user_id=$2 AS mine,b.id AS booking_id
     FROM booking_units bu JOIN bookings b ON b.id=bu.booking_id
     WHERE b.state='confirmed' AND b.starts>=$1::date AND b.starts<$1::date+1
     AND b.equipment_id=ANY($3::int[]) ORDER BY b.starts,bu.unit`
