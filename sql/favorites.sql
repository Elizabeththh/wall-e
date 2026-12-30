CREATE TABLE equipment_favorites (
  user_id int REFERENCES users ON DELETE CASCADE,
  equipment_id int REFERENCES equipment ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(user_id,equipment_id)
);
