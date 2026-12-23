CREATE TABLE audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  happened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id int REFERENCES users,
  transaction_id xid8 NOT NULL DEFAULT pg_current_xact_id(),
  entity text NOT NULL,
  object_id int NOT NULL,
  operation text NOT NULL CHECK(operation IN ('INSERT','UPDATE','DELETE')),
  before_data jsonb,
  after_data jsonb
);
CREATE INDEX audit_object ON audit_log(entity,object_id,id DESC);

CREATE FUNCTION audit_fields(data jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT coalesce(jsonb_object_agg(key,value),'{}'::jsonb)
  FROM jsonb_each(data)
  WHERE key IN ('state','level','specialized','equipment_id','department_id','admin',
    'booking_id','user_id','unit','quantity','starts','ends','decision','valid_until',
    'blocked_until','revoked_at','checked_at')
$$;

CREATE FUNCTION log_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  previous jsonb := to_jsonb(OLD);
  current_row jsonb := to_jsonb(NEW);
BEGIN
  INSERT INTO audit_log(actor_id,entity,object_id,operation,before_data,after_data)
  VALUES (nullif(current_setting('walle.actor',true),'')::int,TG_TABLE_NAME,
    (coalesce(current_row,previous)->>TG_ARGV[0])::int,TG_OP,
    audit_fields(previous),audit_fields(current_row));
  RETURN NULL;
END $$;

DO $$
DECLARE target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['users','bookings','applications','equipment','violations','maintenance_windows']
  LOOP
    EXECUTE format('CREATE TRIGGER audit_write AFTER INSERT OR UPDATE OR DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION log_change(''id'')',target);
  END LOOP;
END $$;
CREATE TRIGGER audit_write AFTER INSERT OR UPDATE OR DELETE ON equipment_access
FOR EACH ROW EXECUTE FUNCTION log_change('equipment_id');
CREATE TRIGGER audit_write AFTER UPDATE ON attendance
FOR EACH ROW EXECUTE FUNCTION log_change('booking_id');
