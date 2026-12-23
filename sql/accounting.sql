CREATE VIEW accounting_errors AS
SELECT 'hours' AS problem,equipment_id,department_id,day,NULL::int AS booking_id FROM quota_errors
UNION ALL
SELECT 'department',b.equipment_id,NULL,b.starts::date,b.id FROM bookings b
LEFT JOIN booking_departments d ON d.booking_id=b.id WHERE d.booking_id IS NULL;

CREATE FUNCTION protect_accounts() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '申请院系和已用机时由预约事务维护' USING ERRCODE='23514';
END $$;

CREATE TRIGGER fixed_department BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON booking_departments
FOR EACH STATEMENT WHEN (pg_trigger_depth()=0) EXECUTE FUNCTION protect_accounts();
CREATE TRIGGER protected_balance BEFORE UPDATE OF equipment_id,department_id,day,used OR DELETE OR TRUNCATE ON quota_days
FOR EACH STATEMENT WHEN (pg_trigger_depth()=0) EXECUTE FUNCTION protect_accounts();
CREATE TRIGGER zero_initial_balance BEFORE INSERT ON quota_days
FOR EACH ROW WHEN (pg_trigger_depth()=0 AND NEW.used<>0) EXECUTE FUNCTION protect_accounts();
