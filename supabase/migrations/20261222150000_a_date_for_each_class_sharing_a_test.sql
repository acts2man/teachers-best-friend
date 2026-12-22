-- Assessment.classDates (UI-21): the day each class took a test they share,
-- as {"<class id>": "YYYY-MM-DD"}. A class not listed uses date_given.
--
-- CLAUDE.md, "Workspace persistence": this adds the column and teaches BOTH
-- sync_workspace and get_workspace_json about it. Only a JSON object is
-- stored; anything else, and an empty one, is NULL, which get_workspace_json
-- leaves out. So no value a save sends can fail it. Nothing existing changes.
--
-- Patch style as 20261027233158: each fragment has to be found exactly once.
set lock_timeout = '5s';

alter table public.assessments
  add column if not exists class_dates jsonb;

do $patch$
declare
  def text;
  -- [function, fragment, replacement]
  edits text[][] := array[
    array['sync_workspace',
      'grading_mode, date_given, created_at)',
      'grading_mode, date_given, class_dates, created_at)'],
    array['sync_workspace',
      'then public.safe_date(a->>''dateGiven'') end,',
      'then public.safe_date(a->>''dateGiven'') end, case when jsonb_typeof(a->''classDates'') = ''object'' then nullif(a->''classDates'', ''{}''::jsonb) end,'],
    array['sync_workspace',
      'date_given = excluded.date_given,',
      'date_given = excluded.date_given, class_dates = excluded.class_dates,'],
    array['get_workspace_json',
      '''dateGiven'', to_char(a.date_given, ''YYYY-MM-DD''),',
      '''dateGiven'', to_char(a.date_given, ''YYYY-MM-DD''), ''classDates'', a.class_dates,']
  ];
  fn text;
  i int;
  hits int;
begin
  foreach fn in array array['sync_workspace', 'get_workspace_json'] loop
    def := pg_get_functiondef(case fn
      when 'sync_workspace' then 'public.sync_workspace(uuid,jsonb)'::regprocedure
      else 'public.get_workspace_json(uuid)'::regprocedure end);
    for i in 1 .. array_length(edits, 1) loop
      continue when edits[i][1] <> fn;
      if position(edits[i][3] in def) > 0 then
        continue; -- already applied
      end if;
      hits := (length(def) - length(replace(def, edits[i][2], ''))) / length(edits[i][2]);
      if hits <> 1 then
        raise exception 'class_dates migration: % fragment found % times, expected 1: %', fn, hits, edits[i][2];
      end if;
      def := replace(def, edits[i][2], edits[i][3]);
    end loop;
    execute def;
  end loop;
end
$patch$;
