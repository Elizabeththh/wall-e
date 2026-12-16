-- Upgrade the original single-unit schema in place. Unknown accounts start without grants.
CREATE TABLE departments (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name varchar(50) NOT NULL UNIQUE CHECK (trim(name)<>'')
);
INSERT INTO departments(name) VALUES ('化学学院'),('物理学院'),('材料科学与工程学院'),('实验中心'),('待分配');

ALTER TABLE users ADD COLUMN department_id int REFERENCES departments;
UPDATE users SET department_id = CASE account WHEN 'student' THEN 1 WHEN 'new' THEN 2
  WHEN 'chen' THEN 3 WHEN 'zhou' THEN 3 WHEN 'admin' THEN 4 ELSE 5 END;
ALTER TABLE users ALTER COLUMN department_id SET NOT NULL;

CREATE TABLE equipment_access (
  equipment_id int NOT NULL REFERENCES equipment,
  department_id int NOT NULL REFERENCES departments,
  PRIMARY KEY (equipment_id,department_id)
);
INSERT INTO equipment_access
SELECT e.id,d.id FROM equipment e CROSS JOIN departments d
WHERE (d.id=1 AND e.id IN (1,2,3,4,6,7))
   OR (d.id=2 AND e.id IN (1,2,4,5,7,8))
   OR (d.id=3 AND e.id BETWEEN 1 AND 8);

ALTER TABLE equipment ADD COLUMN quantity integer NOT NULL DEFAULT 1 CHECK(quantity BETWEEN 1 AND 99);
UPDATE equipment SET quantity=CASE id WHEN 4 THEN 3 WHEN 8 THEN 2 ELSE 1 END WHERE id IN (4,8);
ALTER TABLE bookings ADD COLUMN unit int CHECK (unit BETWEEN 1 AND 99);
UPDATE bookings SET unit=1 WHERE state='confirmed';
ALTER TABLE bookings ADD CHECK(state<>'confirmed' OR unit IS NOT NULL);
ALTER TABLE bookings DROP CONSTRAINT no_overlap;
ALTER TABLE bookings ADD CONSTRAINT no_overlap EXCLUDE USING gist
  (equipment_id WITH =, unit WITH =, tsrange(starts,ends,'[)') WITH &&) WHERE (state='confirmed');

CREATE FUNCTION guard_unit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.state='confirmed' AND NEW.unit > (SELECT quantity FROM equipment WHERE id=NEW.equipment_id FOR UPDATE)
    THEN RAISE EXCEPTION '机号超出设备台数'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER unit_guard BEFORE INSERT OR UPDATE OF equipment_id,unit,state ON bookings
FOR EACH ROW EXECUTE FUNCTION guard_unit();

CREATE FUNCTION guard_quantity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.quantity<OLD.quantity AND EXISTS (
    SELECT FROM bookings WHERE equipment_id=OLD.id AND state='confirmed' AND ends>localtimestamp
      AND unit>NEW.quantity
  ) THEN RAISE EXCEPTION '待移除的机号仍有排期，请先处理预约'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER quantity_guard BEFORE UPDATE OF quantity ON equipment
FOR EACH ROW EXECUTE FUNCTION guard_quantity();

CREATE OR REPLACE VIEW schedule AS
SELECT b.id,b.equipment_id,b.user_id,b.starts,b.ends,b.purpose,b.state,b.created_at,
  CASE WHEN state='waiting' AND starts<=localtimestamp THEN 'expired'
       WHEN state='confirmed' AND ends<=localtimestamp THEN 'completed'
       WHEN state='confirmed' AND starts<=localtimestamp THEN 'running'
       ELSE state END AS status, b.unit
FROM bookings b;
