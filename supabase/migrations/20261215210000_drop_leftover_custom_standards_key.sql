-- custom_standards_per_framework (20261014051729) replaced the unique key on
-- (teacher_id, code) with custom_standards_identity_key on
-- (teacher_id, framework, grade, subject, code), so a teacher can keep the same
-- code in two frameworks. The repository's copy of that migration drops the old
-- index; the copy production recorded (an in-place patch) does not, and the
-- index was dropped on production by hand. A database rebuilt from production's
-- recorded history therefore kept the old key and would refuse the second
-- framework's copy of a code. This records the drop so every rebuild ends where
-- production is. On production itself it changes nothing (the index is gone).
set lock_timeout = '5s';
drop index if exists public.custom_standards_key;
