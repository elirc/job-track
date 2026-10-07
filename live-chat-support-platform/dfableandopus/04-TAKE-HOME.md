# Take-home: idempotent message sends

Time box: 3 to 4 hours. Work in this repository. No new runtime dependencies.

## The brief as a company would write it

Our support agents have started reporting duplicate messages. We reproduced it: a customer on a weak connection sends a message, the acknowledgement does not arrive before the client's timeout, the client retries, and the server happily writes a second message. `saveMessage` mints a fresh id with `uuidv4()` on every call (`server/src/socket.js:58`) and nothing looks for a message it has already stored, so a retry is indistinguishable from a new send.

Add an idempotency key to the send path so a retried send returns the original message instead of creating a second one. `astraupskill/VERIFICATION.md` already lists the missing key as a known gap, and `astraupskill/05-PRACTICE.md` exercise 3 sets the direction.

## Scope

**1. The event contract.**

`sendMessageSchema` extends `joinRoomSchema` with content and an optional attachment (`server/src/lib/validation.js:33-36`). Add a client-generated key to it. Decide whether it is required or optional and say why in your notes: making it required is a breaking change for any client that has not shipped yet, making it optional means the old duplicate path still exists for anyone who omits it. Whatever you choose, the key must be validated the way everything else is, so a malformed one is rejected by `onValidated` with "Invalid event payload" and reaches no database code (`server/src/socket.js:79-80`).

**2. Storage.**

The key belongs in the `messages` table with a uniqueness constraint that makes a duplicate impossible rather than unlikely. Decide the scope of that constraint and defend it: a key unique globally, unique per room, or unique per sender are three different promises. The schema is created with `CREATE TABLE IF NOT EXISTS` on startup (`server/src/db/database.js:15-65`), which means an existing `chat.db` will not pick up a new column. Handle that: either an explicit migration step or a documented reset through `npm run reset:db`, which deletes the db plus its `-wal` and `-shm` files.

**3. The handler.**

A repeat send must return the stored message through the same acknowledgement shape as a first send, `{ ok: true, message }` (`server/src/socket.js:126`). Decide whether it re-broadcasts `new_message` to the room and justify the choice: re-broadcasting is safe for a client that keys its list by message id and is a visible duplicate for one that appends blindly. The lookup and the insert must be in one transaction, for the same reason the read-through's range query is (`server/src/socket.js:134-144`).

## Acceptance criteria

1. Two `send_message` events with identical payloads and the same key produce one row in `messages` and two acknowledgements carrying the same message id.
2. The same key sent by a different user, or in a different room, behaves according to the scope you chose, and there is a test for it either way.
3. A malformed key returns `{ ok: false, error: 'Invalid event payload' }` with no write.
4. A retry that arrives after the original committed returns the original content, not the retry's content, if the two differ. Say in your notes what that means for a client that edits before retrying.
5. The receipt and room-timestamp writes are not repeated on a duplicate send: `rooms.updated_at` must still reflect the first send.
6. All 14 existing cases in `test/socket.test.cjs` still pass, unmodified.

## What to submit

- The diff, as a patch or a branch.
- `NOTES.md`, one page at most: the required-versus-optional decision, the uniqueness scope, the re-broadcast decision, the migration story, and the first thing you would fix with another hour.
- The test output.

Run the suite from the repository root:

```
npm test
```

which is `node --test --test-concurrency=1`. The flag runs test files one at a time; with a single file it changes nothing today. What matters is that the tests inside `test/socket.test.cjs` run in sequence and share one in-memory database, set by `process.env.CHAT_DB_PATH = ':memory:'` before the database module loads (`test/socket.test.cjs:12`) and wiped in `beforeEach` (`test/socket.test.cjs:60-65`). You will need `npm ci --prefix server && npm ci --prefix client` first, because the tests resolve `socket.io` and `socket.io-client` out of those two package trees (`test/socket.test.cjs:8-11`).

Add your cases to `test/socket.test.cjs` using its existing helpers, especially `next(socket, names, action)` (lines 20-31), which waits for named events with a 10 second failure timeout. Do not add sleeps; the suite deliberately has none.

## Grading rubric

| Criterion | Strong | Weak |
|---|---|---|
| Duplicate impossible, not unlikely | A database uniqueness constraint backs the check, and the lookup plus insert are one transaction | An in-memory `Set` of recent keys, or a check-then-insert with a gap |
| Contract honesty | The required-versus-optional decision is stated with its consequence for existing clients | Silently optional, so the duplicate path survives untested |
| Reuses the project's shapes | Key validated in `sendMessageSchema`, rejection through `onValidated`, ack unchanged | A new error string or a bespoke validation branch |
| Side effects not repeated | A duplicate send does not bump `rooms.updated_at` or rewrite the receipt | Re-runs the whole `saveMessage` transaction on the retry |
| Migration | Either a real migration or an explicit documented reset; not silence | Adds a column to the `CREATE TABLE IF NOT EXISTS` block and assumes everyone has a fresh database |
| Test quality | Cases assert row counts and returned ids, and at least one fails against the pre-change code | Asserts only `ok: true` twice |
| Honesty | `NOTES.md` names what is still unprotected, for example concurrent retries from two processes | Claims exactly-once delivery |

## Reviewer's notes

The first thing I look for is the constraint. A candidate who dedupes with a `Map` of recent keys has solved the demo and not the problem: the process restarts, the map empties, and the duplicate arrives. This codebase already treats the database as the authority on uniqueness, with `PRIMARY KEY (message_id, user_id)` on `read_receipts` (`server/src/db/database.js:57`) making receipts idempotent, and `ON CONFLICT ... DO UPDATE` on the receipt insert (`server/src/socket.js:13-14`) turning a repeat into an update of `read_at` rather than an error. Do the same thing.

Second, the transaction boundary. Check-then-insert without a transaction is the bug this project already found in itself once, in the read-through handler, and the course documents it as the seventh defect. If your lookup and insert are two statements outside a `db.transaction`, two retries racing produce exactly the duplicate you were hired to prevent.

Third, what happens to the other writes. `saveMessage` does three of them (`server/src/socket.js:60-63`), and a naive implementation that returns early only after running the transaction will have bumped the room's activity timestamp for a message it did not store. Criterion 5 exists to catch that.

Last, `NOTES.md`. Idempotency is a word people use to mean four different things. Tell me which promise you implemented: at-most-once storage for a given key, or at-most-once delivery, which you have not implemented and cannot with an in-process event hub (`server/src/socket.js:124` broadcasts to one process only). Naming that boundary honestly is worth more to me than the diff.
