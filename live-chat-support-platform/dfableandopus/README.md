# Interview pack: live chat support platform

Interview material for this Express + Socket.IO + better-sqlite3 support chat with a Vite React client. The sibling course `../astraupskill/` explains how it works; this folder is about answering for it in a hiring loop.

## The pitch

I took a realtime support chat that had no test command and six reproducible defects in its live state, and made its state explainable. Presence counted connections instead of users, so closing one of two tabs made a person disappear. A socket could change its identity mid-session by joining again. A message could be stored even though its acknowledgement failed. And a read receipt marked every message with a timestamp less than or equal to the target, so messages sharing a millisecond were marked wrongly. The repair gave each room a map of users, each holding a `Set` of socket ids (`server/src/socket.js:24-38`), bound one identity per connection (`server/src/socket.js:40-50`), put the message insert, room touch and sender receipt in one `db.transaction` (`server/src/socket.js:57-68`), and made the read-through resolve its range by `created_at` plus `rowid` inside a transaction (`server/src/socket.js:134-144`). Six failing tests became fourteen passing ones over real Socket.IO connections and a real in-memory SQLite database.

## Target stack

Node and JavaScript throughout: Express routes, a Socket.IO event API, Zod validation shared between both, synchronous better-sqlite3 with explicit transactions, and a React 19 client. That is close to what most CRUD job descriptions mean, with one extra dimension worth rehearsing: half the API surface here is events, not HTTP, so "what status code" becomes "what acknowledgement" and the equivalence has to be argued rather than assumed.

## Two-week use

- Days 1-2: `01-INTERVIEW-QUESTIONS.md` group A with `server/src/socket.js` open.
- Days 3-5: group B, especially the read-through boundary and the transaction rollback.
- Days 6-7: `03-CODE-READING-DRILL.md` timed and cold.
- Days 8-9: `02-STORIES-AND-RESUME.md` out loud; the presence story is the one non-engineers understand fastest.
- Days 10-12: `04-TAKE-HOME.md` against `test/socket.test.cjs`.
- Days 13-14: `05-SYSTEM-DESIGN-FOLLOWUPS.md`, with `06-FLASHCARDS.md` throughout.

## Files

- [01-INTERVIEW-QUESTIONS.md](01-INTERVIEW-QUESTIONS.md)
- [02-STORIES-AND-RESUME.md](02-STORIES-AND-RESUME.md)
- [03-CODE-READING-DRILL.md](03-CODE-READING-DRILL.md)
- [04-TAKE-HOME.md](04-TAKE-HOME.md)
- [05-SYSTEM-DESIGN-FOLLOWUPS.md](05-SYSTEM-DESIGN-FOLLOWUPS.md)
- [06-FLASHCARDS.md](06-FLASHCARDS.md)
