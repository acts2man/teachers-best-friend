-- The app's address is gradelume.com (22 Dec 2026). The job that collects
-- finished class sets when no browser is open asks at the address written here,
-- and nowhere else in the database. gradelume.com is the one that answers:
-- Netlify sends www there, and a POST does not survive a redirect.
-- Apply only once gradelume.com/api/version answers 200.
-- cron.schedule with an existing name replaces that job.
set lock_timeout = '5s';

select cron.schedule(
  'collect-finished-grading',
  '* * * * *',
  $cron$ select public.request_scan_collection('https://gradelume.com'); $cron$
);
