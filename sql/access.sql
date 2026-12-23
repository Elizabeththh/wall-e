CREATE TABLE department_readers (
  role_name name NOT NULL,
  department_id int REFERENCES departments,
  PRIMARY KEY(role_name,department_id)
);

CREATE VIEW my_departments WITH (security_barrier=true) AS
SELECT department_id FROM department_readers WHERE role_name=current_user;

ALTER TABLE quota_days ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_departments ON quota_days FOR SELECT
  USING (department_id IN (SELECT department_id FROM my_departments));

CREATE VIEW audit_summary WITH (security_barrier=true) AS
SELECT id,happened_at,actor_id,transaction_id,entity,object_id,operation FROM audit_log;

-- Grant to an existing, dedicated role. Deployment owns role creation and passwords.
CREATE PROCEDURE grant_report(reader name, dept int)
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname=reader AND NOT rolsuper
    AND NOT rolbypassrls AND NOT rolcreaterole AND rolname<>current_user)
  THEN RAISE EXCEPTION '请选择独立、无特权的报表角色'; END IF;
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO %I',current_schema(),reader);
  IF dept IS NULL THEN
    EXECUTE format('GRANT SELECT ON audit_summary TO %I',reader);
  ELSE
    INSERT INTO department_readers VALUES(reader,dept) ON CONFLICT DO NOTHING;
    EXECUTE format('GRANT SELECT ON quota_days,my_departments TO %I',reader);
  END IF;
END $$;
