export const slotsQuery = `SELECT bu.equipment_id,bu.unit,extract(hour from bu.starts)::int AS start,
     extract(hour from bu.ends)::int AS end,b.user_id=$2 AS mine,b.id AS booking_id
     FROM booking_units bu JOIN bookings b ON b.id=bu.booking_id
     WHERE b.state='confirmed' AND bu.starts>=$1::date AND bu.starts<$1::date+1
     AND bu.equipment_id=ANY($3::int[]) ORDER BY bu.starts,bu.unit`
