# Marketing images

| File | Where it appears |
|------|------------------|
| `teacher-overwhelmed.png` | Top of For teachers |
| `scanning-worksheet.png` | Home, "It does the first pass" |
| `one-on-one.png` | For teachers, the writing section |
| `marking-work.png` | "There's a stack on your desk right now.", last on Home and For teachers |
| `screens/*` | Real app screens, filled with a made-up class of 24 |
| `stack/*` | The papers in the 3D story at the top of Home. Made-up students and made-up work |

`stack/sheets.webp` and `stack/answers.webp` hold 24 pictures each, six across
and four down, one place per student: the first twelve wrote 182 to question 4,
the other twelve wrote 106. `components/marketing/living-stack-scene.ts` relies
on that order. `still.webp` and `still-phone.webp` are pictures of the 3D stack
itself, shown while it loads and wherever it cannot run; retake them if the
scene changes.

Any landscape photo works for the four photos: each is cropped to fill its
frame. Replace a file at the same path and update its `alt` text where it is used.
