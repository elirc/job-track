# Stories and resume lines: live chat support platform

## Story 1: the customer who kept leaving

**Situation.** With the chat open in two tabs, closing one made the customer vanish from the room's presence while the other tab was still connected. This was found by reproduction (a failing test), not by user reports; tell it that way.

**Task.** Find out whether connections were dropping or the bookkeeping was wrong, then fix it without changing what the client renders.

**Action.** Presence stored one entry per socket, so two tabs meant two entries for one person and the first disconnect removed the user. I rebuilt the structure so a room maps user ids to `{ user, sockets: Set }`, adding a socket id on join and removing only that id on disconnect, dropping the user when their set empties and the room when no users remain (`server/src/socket.js:24-38`). The wire format stayed a list of `userId|name|role` strings so the client needed no change, and a comment records that the internal model never parses that string back (`server/src/socket.js:18`).

**Result.** "closing one of two tabs preserves unique-user presence until the last tab closes" (`test/socket.test.cjs:69`) is now a test over two real websocket connections. It was one of six cases that failed against the original code; the suite finished at fourteen passing with zero failures.

## Story 2: the message that was saved after the send failed

**Situation.** A send did three writes: insert the message, bump the room's `updated_at`, insert the sender's own read receipt. They were independent, and the broadcast did not depend on all three. When the receipt write failed, the sender saw an error, everyone else saw the message, and the database kept it.

**Task.** Make a send either fully happen or not happen at all, and prove the negative rather than asserting a flag.

**Action.** Wrapped all three writes in a single `db.transaction` that also reads the saved row back with its sender name and read count (`server/src/socket.js:57-68`), and moved the broadcast and the acknowledgement below it, with the comment on line 123 stating that only committed records are broadcast.

**Result.** The regression installs a real SQLite trigger that aborts the receipt insert, then asserts the message count is zero, the room row matches its previous snapshot, and no `new_message` event was observed (`test/socket.test.cjs:102`). Asserting database state instead of the callback's `ok` flag is what makes the test worth keeping.

## Story 3: the read receipt that marked too much, twice

**Situation.** Marking a conversation read used `created_at <= target`. Timestamps are ISO strings with millisecond resolution, so three messages sent in the same millisecond all got marked when the user had only read through the second.

**Task.** Define a read boundary that is total, and make the history view agree with it.

**Action.** The repaired query resolves the target's SQLite `rowid` and selects `created_at < ? OR (created_at = ? AND rowid <= ?)` (`server/src/socket.js:138-140`), and the history queries gained the same tie-break in their ordering (`server/src/lib/chatService.js:99`). Then, while writing the course chapter for this repair, I noticed the range read was still outside the transaction that wrapped the receipt writes, so a message committed between the read and the writes would be skipped while the acknowledgement claimed otherwise. Both reads and all writes moved inside one `db.transaction` (`server/src/socket.js:134-144`).

**Result.** The tie case is pinned by "read-through does not mark a later message sharing the target timestamp" (`test/socket.test.cjs:114`) and the transaction boundary by a fourteenth test asserting that a message committed afterwards with an earlier timestamp is not marked by that read-through (`test/socket.test.cjs:196`); that test documents the contract but would also pass against the old handler. The scope is stated rather than oversold: better-sqlite3 transactions are synchronous, so in one process the interleaving cannot occur; the boundary matters once a second process writes the same file.

## Resume bullets

- Rebuilt websocket presence from per-connection entries to per-user entries owning a set of socket ids, eliminating a defect where closing one of two browser tabs removed a still-connected user from the room.
- Made message delivery atomic by moving the message insert, room activity update and sender read receipt into one SQLite transaction and broadcasting only after commit; a fault-injected receipt failure now leaves no stored message and emits no event.
- Replaced a timestamp-only read-receipt range with a `created_at` plus `rowid` boundary and aligned history ordering with it, removing over-marking for messages sharing a millisecond.
- Bound one demo identity per socket connection and required later events to match both the identity and a joined room, closing paths that allowed identity switching and sends into rooms the connection had never joined.
- Introduced the project's first test command and a fourteen-case integration suite over real Socket.IO connections and an in-memory SQLite database, with no arbitrary delays; six cases failed against the original implementation.

## 60-second spoken summary

"It is a support chat: Express and Socket.IO on the server, better-sqlite3 for storage, a React client. It had no tests when I started, and six defects in its live state. The one to picture is presence. It counted connections, not people, so if you had the chat open in two tabs and closed one, the agent watching you saw you leave while you were still typing. I gave each room a map of users, each owning a set of socket ids, so a disconnect removes only its own id. The second one is more interesting technically: sending a message did three separate writes and broadcast without waiting for all of them, so a failed receipt write could leave a stored message that the sender had been told failed. That is one transaction now, and the broadcast happens after it commits. The third is the read receipt. It marked everything with a timestamp less than or equal to the target, and several messages can share a millisecond, so it over-marked. It now breaks ties on SQLite's rowid. Then, writing the course chapter for that fix, I found the range read was still outside the transaction, so I moved it in and added a fourteenth test. Six failing tests became fourteen passing ones, over real websocket connections."

## What I would do next

From `astraupskill/05-PRACTICE.md` and the limits in `astraupskill/VERIFICATION.md`:

1. A complete message cursor. History paginates on `created_at < ?` alone (`server/src/lib/chatService.js:98`), so a page boundary that lands on tied timestamps can skip or repeat a message even though the ordering breaks the tie.
2. Idempotent sends. Every `send_message` mints a new uuid (`server/src/socket.js:58`), so a client retry after a timeout creates a second message.
3. A single-query room summary. `getRoomsForUser` runs two extra queries per room for the last message and the unread count (`server/src/lib/chatService.js:33-77`).
4. Trusted access. Identity is caller-supplied, `GET /api/rooms` grants agent-wide visibility to anyone who passes `role=agent` (`server/src/routes/api.js:50-62`), and attachment urls are validated by shape, not ownership.
