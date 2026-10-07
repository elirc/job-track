# Worked repair: make live state explainable

The original project had no runnable test command. The first implementation step added a root integration-test command and an isolated database option. The six initial tests then ran against the original socket behavior and all failed. They reproduced multi-tab presence loss, repeated-join notifications, sends without joining, identity changes on one connection, partial message writes, and overly broad read receipts for tied timestamps.

## The repaired read-through, as it now stands

This is the `mark_read` handler's core (`server/src/socket.js:134-145`; the handler starts at line 129), described in the next section and in "Define the read-through boundary" below. Both reads and every receipt write are inside the one `db.transaction`, and the tie-break is `created_at` plus `rowid` rather than `<=` on the timestamp alone.

```js
      const marked = db.transaction(() => {
        const target = db.prepare('SELECT rowid AS sequence, created_at FROM messages WHERE id = ? AND room_id = ?')
          .get(payload.uptoMessageId, payload.roomId);
        if (!target) return null;
        const rows = db.prepare(`SELECT id FROM messages WHERE room_id = ?
          AND (created_at < ? OR (created_at = ? AND rowid <= ?))`)
          .all(payload.roomId, target.created_at, target.created_at, target.sequence);
        const now = new Date().toISOString();
        for (const row of rows) markRead.run(row.id, state.userId, now);
        return rows.length;
      })();
      if (marked === null) return reject(ack, 'Message not found in this room');
```

## A seventh defect, found while writing this course

The delivered `mark_read` handler read the target row and the range of earlier messages *outside* the transaction and only wrapped the receipt inserts. Between the range read and the inserts another connection could commit a message that belonged in the range (same room, earlier or equal timestamp), and the loop would never mark it; the acknowledgement would still say "read up to here". The fix pass moves the two reads and the writes into one `db.transaction` (`server/src/socket.js`, the `marked` block), so the range and the receipts are computed against the same committed state, and a fourteenth test pins the boundary: a message committed after the read-through with an earlier timestamp is not marked by that read-through, and is marked by the next one. better-sqlite3 transactions are synchronous, so in one process the interleaving cannot happen; the boundary matters the moment a second process (a worker, a migration) writes to the same file. A course that finds a bug in its own fix is telling you the truth about how bugs work.

Two limits on that claim, both visible in the source. First, the fourteenth test (`test/socket.test.cjs:196`) inserts the late message *after* the `read_update` arrives, so it would also pass against the pre-fix handler: in one synchronous process nothing can interleave. It documents the contract that the range is recomputed on each call; it cannot reproduce the race. Second, `db.transaction(...)` in better-sqlite3 opens a deferred `BEGIN`, so with a second process the read runs before the write lock is taken. In WAL mode a competing commit in that window makes the first receipt write fail (SQLite reports `SQLITE_BUSY_SNAPSHOT`) instead of under-marking; `onValidated` catches it and rejects with "Unable to complete chat operation" (`server/src/socket.js:82-84`). Calling `.immediate()` on the transaction would take the write lock before the reads.

## Repair the ownership model

[The socket module](../server/src/socket.js) now separates a user from the connections that represent them. Each room contains user entries with a Set of socket IDs. A disconnect removes only its own ID. The user entry and room map are removed when empty, so stale presence does not accumulate indefinitely.

A repeated join checks `state.roomIds` before adding participation or broadcasting presence. It can still return recent history to the requesting socket, but it does not advertise a new presence change. The test waits for the joined-room event as an ordering barrier and verifies that no extra presence notification preceded it. This tests behavior without an arbitrary delay.

## Establish one connection identity

`bindIdentity` records the accepted demo identity for a socket. An attempt to join again with a different user ID, name, or role is rejected with a reconnect instruction. `joinedState` checks whether later room events match that connection and one of its joined rooms. The send handler additionally compares the full identity fields; typing derives the displayed name from the stored state.

`watch_as_agent` checks an existing agent demo session and binds the same connection identity before joining the agent notification room. The tests cover both rejection of a customer session and successful agent subscription before a room join. The session source remains caller-controlled, so this is a consistency repair rather than production authentication.

## Put the message operation in one transaction

The save transaction inserts the message, updates the room's activity timestamp, and marks the sender's own message read. It returns the saved row with sender/read metadata. The outer handler broadcasts and acknowledges only after the transaction returns successfully.

The regression creates a SQLite trigger that aborts the receipt insert. Before the fix, one message remained stored despite a failed acknowledgement. After the fix, the message count stays zero, the room row matches its previous snapshot, and no new-message event is observed. The test protects the full business effect, not only the callback's `ok` flag.

## Define the read-through boundary

The old receipt query included every message with a timestamp less than or equal to the target. The repaired query resolves the target's SQLite rowid and uses timestamp plus rowid to distinguish ties. History queries add the same tie-breaker before reversing results into display order.

The test inserts three messages at one timestamp, marks through the second, and expects receipts only for the first two. It also requests the latest two messages and verifies their display order. These assertions connect the read boundary to the history ordering rather than testing two unrelated implementation details.

## Keep the browser aligned with the stricter contract

[App.jsx](../client/src/App.jsx) now uses a stable sorted room-ID key for room subscriptions. Presence updates can replace room objects without rejoining forever. Connection changes trigger rejoining after reconnect. Switching the demo user disconnects the old socket and clears typing/composer state. A joined-room ref gates read/send actions so they do not run before the server has accepted membership.

The client also marks the selected room's returned join history as read after membership is established. That closes a race where an early history fetch could otherwise send a receipt event before joining. These browser changes passed the production build and source review; their complete React interaction behavior still needs browser tests, as recorded in [verification](VERIFICATION.md).

Finally, [the validation module](../server/src/lib/validation.js) provides bounded schemas for every socket event. A shared wrapper handles null payloads, invalid fields, optional acknowledgement callbacks, and generic operational failures. The final suite verifies malformed events do not prevent a later valid join and send.
