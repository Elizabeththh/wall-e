CREATE TABLE user_avatars (
  user_id int PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  image bytea NOT NULL CHECK (
    octet_length(image) BETWEEN 4 AND 131072
    AND substring(image FROM 1 FOR 3) = decode('ffd8ff','hex')
    AND substring(image FROM octet_length(image)-1) = decode('ffd9','hex')
  )
);

CREATE FUNCTION audit_avatar() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO audit_log(actor_id,entity,object_id,operation,before_data,after_data)
  VALUES (nullif(current_setting('walle.actor',true),'')::int,TG_TABLE_NAME,
    coalesce(NEW.user_id,OLD.user_id),TG_OP,
    CASE WHEN TG_OP <> 'INSERT' THEN jsonb_build_object('bytes',octet_length(OLD.image)) END,
    CASE WHEN TG_OP <> 'DELETE' THEN jsonb_build_object('bytes',octet_length(NEW.image)) END);
  RETURN NULL;
END $$;
CREATE TRIGGER avatar_changes AFTER INSERT OR UPDATE OR DELETE ON user_avatars
FOR EACH ROW EXECUTE FUNCTION audit_avatar();
