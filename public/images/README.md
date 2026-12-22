# Marketing images

| File | Where it appears |
|------|------------------|
| `teacher-overwhelmed.png` | Top of For teachers |
| `scanning-worksheet.png` | Home, "It does the first pass" |
| `one-on-one.png` | For teachers, the writing section |
| `marking-work.png` | "There's a stack on your desk right now.", last on Home and For teachers |
| `district-team.webp` | Top of For districts |
| `district-small-group.webp` | For districts, the intervention section |
| `district-hallway.webp` | For districts, last section |
| `screens/*` | Real app screens, filled with a made-up class of 24 |
| `stack/*` | The papers in the 3D story at the top of Home. Made-up students and made-up work |

`stack/sheets.webp` and `stack/answers.webp` hold 24 pictures each, six across
and four down, one place per student: the first twelve wrote 182 to question 4,
the other twelve wrote 106. `components/marketing/living-stack-scene.ts` relies
on that order. `still.webp` and `still-phone.webp` are pictures of the 3D stack
itself, shown while it loads and wherever it cannot run; retake them if the
scene changes.

The three `district-*` photos were made with an AI image model (Z-Image Turbo, 22 Dec 2026);
nobody in them is a real person or customer. `screens/coverage`, `demand`, `group` and `report`
are the browser-check fixture's sample class: a test's Standards report tab, a Shared skill gaps
card and the printed student report. Retake them when those screens change.

Any landscape photo works for the photos: each is cropped to fill its
frame. Replace a file at the same path and update its `alt` text where it is used.
