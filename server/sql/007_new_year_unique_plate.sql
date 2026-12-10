DO $$
BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS new_year_participants_plate_uidx
    ON new_year_participants (plate);
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'В реестре акции есть несколько регистраций на один госномер. Проверьте записи перед применением лимита.';
END;
$$;

ALTER TABLE new_year_participants
  DROP CONSTRAINT IF EXISTS new_year_participants_phone_plate_key;
