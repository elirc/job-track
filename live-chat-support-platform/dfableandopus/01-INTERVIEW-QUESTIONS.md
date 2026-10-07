# Interview questions: live chat support platform

27 questions with model answers, marked **junior** or **mid**. Every technical answer names a real file and line.

## Group A: screening (7)

### A1. What is the data model? **junior**

Four tables plus a join, all created on startup in `server/src/db/database.js`. `users` (line 15) holds id, name and a role constrained by `CHECK(role IN ('agent','customer'))`. `rooms` (line 23) holds the conversation with `created_by` and an `updated_at` used for sidebar ordering. `room_participants` (line 32) is the membership join, keyed on `(room_id, user_id)`. `messages` (line 42) holds content, an optional `attachment_json` blob and `created_at`. `read_receipts` (line 53) is keyed on `(message_id, user_id)`, which is what makes marking a message read idempotent.

### A2. Trace a message from the client to every other browser. **junior**

The client emits `send_message`. `onValidated` parses the payload with `sendMessageSchema` and rejects with "Invalid event payload" if it fails (`server/src/socket.js:80`). `joinedState` confirms this socket joined that room and, for sends, that the name and role match the identity bound to the connection (`server/src/socket.js:118-121`). `saveMessage` runs as a `db.transaction`: insert the message, bump `rooms.updated_at`, insert the sender's own read receipt, then select the row back with its sender name and read count (`server/src/socket.js:57-68`). Only after that returns does the handler broadcast `new_message` to the room, notify the `agents` room, and acknowledge.

### A3. Where does validation live? **junior**

One module, two transports. `server/src/lib/validation.js` defines the Zod schemas, and both sides use them: HTTP routes through `validateOrRespond` (line 41), which returns a 400 with `{ message: 'Validation failed', errors: [...] }`, and socket events through `onValidated` (`server/src/socket.js:75`), which answers the acknowledgement with `{ ok: false, error: 'Invalid event payload' }`. Same rules, different failure shape, because an event has no status code.

### A4. How is presence tracked? **mid**

`onlineByRoom` is a `Map` of roomId to a `Map` of userId to `{ user, sockets: Set }` (`server/src/socket.js:8` and `24-29`). Adding presence adds a socket id to the user's set; removing deletes only that id and drops the user only when the set is empty, and drops the room when no users remain (`server/src/socket.js:31-38`). That is the whole point of the structure: a person with two tabs is one online user, and closing one tab does not make them vanish.

### A5. What does the client actually receive as the presence list? **junior**

A list of `userId|name|role` strings plus a count, emitted by `emitPresence` (`server/src/socket.js:19-21`). The comment on line 18 is the honest note: the wire representation was kept as it was, and the internal ownership model never parses that string back. It is a compatibility decision, not a design one, and I would say so rather than defending pipe-delimited payloads as a choice.

### A6. What runs over HTTP rather than sockets? **junior**

Session upsert, room list, room creation, message history, the agent dashboard, message search and file upload, all in `server/src/routes/api.js`. The split is roughly "things a page load needs" over HTTP and "things that happen while you watch" over sockets. Note `GET /api/rooms` merges persisted rows with live memory: it calls `getOnlineCount` from `req.app.locals` (`server/src/routes/api.js:57-62`), which is the function returned by `createSocketServer` (`server/src/socket.js:171`).

### A7. How does a file attachment work? **mid**

Two steps on purpose. `POST /api/uploads` takes the file through multer with a 10 MB limit and returns only metadata: a `/uploads/<filename>` url, the original name, the mime type and the size (`server/src/routes/api.js:205-219`). The client then sends that object inside `send_message`, where `attachmentSchema` re-validates it, including a regex that pins the url to `/uploads/` plus a safe filename (`server/src/lib/validation.js:28`). The limit worth stating: that regex proves the shape of the string, not that a file exists behind it, and `astraupskill/VERIFICATION.md` says so explicitly.

## Group B: deep dive (10)

### B1. Which defect is the one you tell people about first? **mid**

Presence counting connections instead of users. With two tabs open the same person was added twice, and closing one tab removed the user entirely, so a customer would appear to leave while still typing. The repair separates the person from the connections representing them, and the test is "closing one of two tabs preserves unique-user presence until the last tab closes" (`test/socket.test.cjs:69`). It is the best first story because a non-engineer understands the symptom immediately and the fix is a data-structure change, not a framework trick.

### B2. What was wrong with the message write? **mid**

The message insert, the room timestamp update and the sender's own read receipt were separate writes, and the broadcast did not wait for all of them. A failure in the receipt left a stored message the sender had been told failed. They are now one `db.transaction` (`server/src/socket.js:57`), and the handler broadcasts only after it returns, with the comment on line 123 saying exactly that. The test injects a real SQLite trigger that aborts the receipt insert and then asserts the message count is zero, the room row is unchanged and no `new_message` event arrived (`test/socket.test.cjs:102`).

### B3. Explain the read-through query. Why `rowid`? **mid**

`mark_read` marks every message in the room up to and including a target. The original compared `created_at <= target`, and because `created_at` is an ISO string with millisecond resolution, several messages can share one value; marking through the second of three tied messages marked all three. The repaired range is `created_at < ? OR (created_at = ? AND rowid <= ?)` (`server/src/socket.js:138-140`), using SQLite's `rowid` as the tie-break, which is monotonic in insertion order. The same tie-break appears in history ordering, `ORDER BY m.created_at DESC, m.rowid DESC` (`server/src/lib/chatService.js:99`), so the read boundary and the display order agree.

### B4. The course says it found a seventh defect in its own fix. What was it? **mid**

The first repair wrapped only the receipt inserts in a transaction, leaving the target lookup and the range read outside it. Between the range read and the writes, another connection could commit a message belonging in that range; the loop would never mark it, and the acknowledgement would still claim "read up to here". The fix moves both reads and every write into one `db.transaction` (`server/src/socket.js:134-144`), with the comment on lines 132-133 naming it as the seventh defect. The honest scope, which `astraupskill/03-WORKED-CHANGE.md` states: better-sqlite3 transactions are synchronous, so within one process the interleaving cannot happen; the boundary matters the moment a second process writes the same file.

### B5. What does `bindIdentity` prevent? **mid**

A connection changing who it claims to be. The first accepted identity is stored against the socket id; a later join with a different userId, name or role returns `null` and the handler answers "Reconnect before changing demo identity" (`server/src/socket.js:40-50` and `92`). `joinedState` then requires later events to come from that same connection and a room it actually joined (`server/src/socket.js:52-55`). Two tests cover it: "a connection cannot switch its established demo identity by joining again" (`test/socket.test.cjs:95`) and "message identity fields must match the established connection identity" (line 188).

The caveat belongs in the same answer: the identity arrives from the client, so this is consistency, not authentication. `astraupskill/VERIFICATION.md` says connection-bound demo identity remains based on caller-controlled session data.

### B6. Why does a repeated join not re-broadcast presence? **junior**

Because nothing changed. The handler checks `state.roomIds.has(payload.roomId)` first, and only when the room is new does it write participation, join the Socket.IO room, add presence and emit (`server/src/socket.js:93-103`). A repeat join still returns the last 50 messages to the requesting socket, which is what a reconnecting tab needs. "rejoining the same room does not produce another presence notification" (`test/socket.test.cjs:79`) uses the `joined_room` event as an ordering barrier rather than a timeout, which is the part worth pointing out in an interview.

### B7. Why is the sender's own receipt written at send time? **mid**

So that "unread" means the same thing everywhere without a special case. `saveMessage` calls `markRead.run(messageId, state.userId, now)` on `server/src/socket.js:63`, and both read models exclude the sender anyway: the per-message `read_count` subquery counts receipts where `rr.user_id != m.sender_id` (`server/src/lib/chatService.js:95`) and the unread count excludes `m.sender_id = ?` (`server/src/lib/chatService.js:58-69`). Writing the receipt keeps the receipts table complete. One thing to volunteer: the receipt upsert is `DO UPDATE SET read_at = excluded.read_at` (`server/src/socket.js:13-14`) and every `mark_read` re-marks the room from its first message (`server/src/socket.js:138-142`), so `read_at` records the last mark, not the first read, including on the sender's own rows.

### B8. What breaks if you delete `db.pragma('foreign_keys = ON')`? **mid**

SQLite would stop enforcing the seven foreign keys declared in the schema (`grep -c "FOREIGN KEY" server/src/db/database.js` prints `7`), including `read_receipts.message_id` and `messages.room_id` with `ON DELETE CASCADE`. Deleting a room would orphan its messages instead of removing them, and a receipt could point at a message that no longer exists, which would make `read_count` and the unread query quietly wrong. It is on line 9 of `server/src/db/database.js` because SQLite defaults it off per connection, which surprises people coming from Postgres.

### B9. Why WAL mode? **junior**

`db.pragma('journal_mode = WAL')` (`server/src/db/database.js:12`) lets readers continue while a write is in progress, which suits a chat where inserts happen continuously and every room list runs several reads. The cost is the extra `-wal` and `-shm` files next to the database, which is why the root `reset:db` script deletes all three (`package.json`).

### B10. What is the acknowledgement contract? **mid**

Every handler answers either through the callback or, when the client did not supply one, by emitting `server_error`. `reject` implements both branches (`server/src/socket.js:71-74`) and `onValidated` wraps the handler in a try/catch that logs the real error and returns the generic "Unable to complete chat operation" (`server/src/socket.js:82-85`). That is the socket equivalent of sanitizing a 500: the client learns the operation failed, the log keeps the detail.

## Group C: behavioral, STAR (5)

### C1. Tell me about a bug users noticed before monitoring did. **mid**

*Situation:* in a two-tab reproduction, a customer "left" the room while still connected; with real users, agents would see exactly that. Say it was found by reproduction, not a user report. *Task:* work out whether it was a disconnect problem or a bookkeeping problem. *Action:* reproduced it with two tabs and found presence stored one entry per connection, so the first tab to close deleted the user. Rebuilt the map as user entries owning a `Set` of socket ids, with removal only dropping its own id (`server/src/socket.js:31-38`). *Result:* the behaviour is now a test rather than a hope: "closing one of two tabs preserves unique-user presence until the last tab closes" (`test/socket.test.cjs:69`), and the suite went from six failing cases to fourteen passing.

### C2. Tell me about making a failure leave nothing behind. **mid**

*Situation:* a message could be persisted after its acknowledgement said the send failed, because the insert, the room touch and the receipt were three separate writes. *Task:* make the send atomic and prove it. *Action:* moved all three into one `db.transaction` and moved the broadcast below it (`server/src/socket.js:57-68` and `122-126`). *Result:* the regression installs a SQLite trigger that aborts the receipt insert, then asserts zero messages, an unchanged room row and no broadcast (`test/socket.test.cjs:102`). Testing the database state rather than the callback's `ok` flag is what makes that test worth keeping.

### C3. Tell me about a bug you found in your own fix. **mid**

*Situation:* while writing the course chapter for the read-through repair, I re-read it and noticed the range read sat outside the transaction that wrapped the writes. *Task:* decide whether a single-process, synchronous SQLite driver made it theoretical enough to ignore. *Action:* it did not, because a second writer to the same file is a normal future event, so both reads and all writes went inside one `db.transaction` (`server/src/socket.js:134-144`) and a fourteenth test documented the contract (`test/socket.test.cjs:196`); be ready to admit it would also pass against the old handler, because in one process nothing can interleave. *Result:* the course documents it as "a seventh defect, found while writing this course", including the caveat that in one process the interleaving cannot occur.

### C4. Tell me about testing something that is normally flaky. **mid**

*Situation:* realtime tests usually end up with sleeps, and sleeps make suites slow and unreliable. *Task:* assert ordering without timing. *Action:* the harness uses a `next(socket, names, action)` helper that waits for named events with a 10 second failure timeout (`test/socket.test.cjs:20-31`), and the repeat-join case waits for `joined_room` as a barrier and asserts no presence event preceded it. The database is real but in-memory, set by `process.env.CHAT_DB_PATH = ':memory:'` before the module loads (`test/socket.test.cjs:12`). *Result:* fourteen tests over real websocket connections with no arbitrary delays.

### C5. Tell me about what your tests do not prove. **junior**

*Situation:* the suite passes and it would be easy to present it as full coverage. *Task:* state the boundary. *Action:* the tests host the socket module on a test HTTP server, so they do not exercise the production Express entrypoint, the REST session, history, search or upload routes, file persistence across restarts, or cross-process presence. *Result:* `astraupskill/VERIFICATION.md` lists all of that, plus the fact that the React effects were source-reviewed and built but never driven in a browser. A candidate who volunteers this reads as more trustworthy, not less.

## Group D: the follow-ups (5)

### D1. "Presence lives in a `Map`. What happens with two server instances?" **mid**

Each process sees only its own connections, so the count is wrong on both and users flicker as they reconnect to different instances. `getOnlineCount` closes over the local map (`server/src/socket.js:171`) and `GET /api/rooms` reads it through `req.app.locals`, so the REST answer inherits the same limit. The usual fix is a Socket.IO adapter backed by Redis for cross-process broadcast plus presence keys with a TTL, so a crashed instance's users expire instead of lingering. `astraupskill/VERIFICATION.md` already names cross-process presence as out of scope.

### D2. "Your history pagination takes a `before` timestamp. Is that safe?" **mid**

Not fully, and the project says so. `getMessages` filters `m.created_at < ?` and orders by `created_at DESC, rowid DESC` (`server/src/lib/chatService.js:80-126`), so the ordering breaks ties but the cursor does not. Two messages sharing a millisecond at a page boundary can be skipped or repeated. The fix is the same tie-break the read-through already uses: a composite cursor of `(created_at, rowid)`, which is practice exercise 2 in `astraupskill/05-PRACTICE.md`.

### D3. "A client retries a send after a timeout. What happens?" **mid**

You get two messages. `saveMessage` mints a fresh `uuidv4()` per call (`server/src/socket.js:58`), so nothing deduplicates. The fix is a client-generated idempotency key stored with a unique constraint, where a repeat returns the existing message instead of inserting: practice exercise 3, and `astraupskill/VERIFICATION.md` lists the missing key as a known gap. The trade-off is that the key has to be part of the event contract, so it is a breaking change to the socket API rather than a server-side detail.

### D4. "The room list is one request. Is it one query?" **mid**

No, and the code admits it. `getRoomsForUser` runs the room query and then, per room, a last-message query and an unread-count query (`server/src/lib/chatService.js:33-77`), with a comment saying one browser request still executes per-room SQL. At ten rooms it is invisible; at a thousand it is the page. The fix is a single grouped query or a maintained summary row, which is practice exercise 5, and the second option brings its own problem: a denormalized counter has to be updated in the same transaction as the message insert or it will drift.

### D5. "How would you make this actually secure?" **mid**

Start by naming what is missing rather than what is present. Identity is whatever the client sends (`server/src/lib/validation.js:4-8` is a shape check, not a credential check), any user can list any room as an agent by passing `role=agent` to `GET /api/rooms` (`server/src/routes/api.js:50-62`), the agent dashboard route has no check at all (`server/src/routes/api.js:118`), and an upload url is validated by regex without ownership. Those combine: the dashboard and unauthenticated search (`server/src/routes/api.js:157`) hand out room ids, and `join_room` only checks that the room exists (`server/src/socket.js:90`) before returning its last 50 messages, so any customer session can read any conversation. Uploads keep their original extension (`server/src/routes/api.js:26`) and are served by `express.static` (`server/src/server.js:23`), so an uploaded `.html` file renders as a page on the API origin. The order I would fix them: real sessions, then server-derived roles, then per-room authorization on both transports, then upload ownership and lifecycle. That is practice exercise 6, and it is deliberately last in the course because every earlier exercise is cheaper to verify.
