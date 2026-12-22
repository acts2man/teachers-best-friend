# Marketing images

| File | Where it appears | Aspect used |
|------|------------------|-------------|
| `teacher-overwhelmed.png` | Story band, right under the hero | 16:9 (4:3 on a phone) |
| `scanning-worksheet.png` | Lead image of the "How it works" section | about 16:8 |
| `one-on-one.png`, `marking-work.png` | Not shown now. They sat beside the placeholder quotes, taken off the home page in December 2026 until there are real ones | |

Any landscape photo works: each is cropped to fill its frame. Replace a file at
the same path, and update its `alt` text in `app/(marketing)/page.tsx`. Images
are lazy-loaded with `next/image`.
