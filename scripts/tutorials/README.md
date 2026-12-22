# Tutorial videos

Six narrated videos, one per step on the How to use page, plus two films: `story` for the home page (`story.cjs`) and `districts` for the For districts hero (`districts.cjs`). Both use the slides in `story-slides.cjs` and the helpers in `film.cjs`. Files are in `public/tutorials/`, shown on the home page
(story), on For teachers (the six) and, inside the app, by
`components/teacher-guide.tsx`). The method comes from MinistryOS (`acts2man/apostolic-scribe-works`,
`scripts/tutorials`). Voice: Parker (Cartesia). No VidIQ. Only the fictional sample class is filmed.

**When a screen changes, remake its video.** The script (`classes.cjs`, `assessment.cjs`, …) holds the
words and the clicks.

```bash
npm run build:netlify            # with NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 and any dummy key
npx next start -p 3180
node scripts/browser-check/make-fixture.mjs
python3 -m venv ~/aenv && ~/aenv/bin/pip install librosa soundfile numpy
cd scripts/tutorials
FAST_TO=99 node record.cjs classes                     # quick test of the clicks
TAKES=3 TUT_PYTHON=~/aenv/bin/python node voice-parts.cjs classes   # one tutorial at a time
node record.cjs classes && node build.cjs classes && node web.cjs classes classes
```

Music beds download from `music/library.json`: one steady level, no ducking.
