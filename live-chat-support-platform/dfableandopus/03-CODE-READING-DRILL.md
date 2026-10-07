# Code reading drill: live chat support platform

Six drills for a screen-share round. Answer before opening the `<details>`. Drills 3 and 6 contain deliberately altered code; everything else is copied from this repository at the lines given.

## Drill 1: explain these three functions

From `server/src/socket.js:24-38`.

```js
  function addPresence(roomId, state, socketId) {
    if (!onlineByRoom.has(roomId)) onlineByRoom.set(roomId, new Map());
    const users = onlineByRoom.get(roomId);
    if (!users.has(state.userId)) users.set(state.userId, { user: state, sockets: new Set() });
    users.get(state.userId).sockets.add(socketId);
  }

  function removePresence(roomId, userId, socketId) {
    const users = onlineByRoom.get(roomId);
    const entry = users?.get(userId);
    if (!entry) return;
    entry.sockets.delete(socketId);
    if (entry.sockets.size === 0) users.delete(userId);
    if (users.size === 0) onlineByRoom.delete(roomId);
  }
```

Describe the shape of `onlineByRoom`, say which line makes two browser tabs behave correctly, and say why the last line of `removePresence` exists.

<details>
<summary>Answer</summary>

`onlineByRoom` is a `Map` from room id to a `Map` from user id to `{ user, sockets: Set }`. Two levels of map and then a set, because there are three distinct things: rooms, people, and the connections representing a person.

The tab behaviour comes from `entry.sockets.delete(socketId)` followed by the size check: a disconnect removes only its own connection, and the user disappears only when their last connection goes. The original code stored one entry per socket, so the first tab to close deleted the person. `test/socket.test.cjs:69` opens two connections, closes one, and asserts the user is still present.

The last line deletes the room's map when it becomes empty. Without it, `onlineByRoom` grows one empty `Map` per room forever, which is a slow leak in a long-lived process and the kind of thing that never shows up in a test but shows up in a heap dump six months later. `getOnlineCount` reads `onlineByRoom.get(roomId)?.size || 0` (`server/src/socket.js:171`), so an empty map and a missing map already answer the same, which is why the cleanup is free.
</details>

## Drill 2: explain this transaction

From `server/src/socket.js:134-144`.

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
```

Why is the `AND room_id = ?` on the target lookup not redundant, why the `rowid` clause, and why do the reads have to be inside the transaction?

<details>
<summary>Answer</summary>

The room filter is authorization, not a lookup convenience. Without it a caller who joined room A could pass a message id from room B, and the range query would then run against room A using a timestamp from a conversation this connection has not joined. (Joining is not access control here: `join_room` only checks that the room exists, `server/src/socket.js:90`.) The handler already checked that the connection joined `payload.roomId` through `joinedState` (`server/src/socket.js:130`), so scoping the lookup keeps those two facts consistent. A missing target becomes "Message not found in this room" rather than an empty mark (line 145).

The `rowid` clause makes the boundary total. `created_at` is an ISO string, so three messages can share a millisecond, and `<=` on the timestamp alone marks all three when the user has read two. `rowid` is monotonic in insertion order, so `created_at < t OR (created_at = t AND rowid <= r)` is exact. The history queries use the same tie-break in their ordering (`server/src/lib/chatService.js:99`).

The reads belong inside the transaction because otherwise another connection can commit a qualifying message between the range read and the writes; that message is never marked while the acknowledgement claims everything up to the target is read. The comment on lines 132-133 calls this the seventh defect, and `astraupskill/03-WORKED-CHANGE.md` is explicit that in a single synchronous better-sqlite3 process the interleaving cannot happen, so this is a boundary for the day a second writer appears.
</details>

## Drill 3: spot the bug

This is **not** the code in the repository. One thing has been changed in `saveMessage`. Find it and say what a user sees.

```js
  const saveMessage = db.transaction((state, payload) => {
    const messageId = uuidv4();
    const now = new Date().toISOString();
    insertMessage.run(messageId, payload.roomId, state.userId, payload.content || null,
      payload.attachment ? JSON.stringify(payload.attachment) : null, now);
    updateRoom.run(now, payload.roomId);
    const message = db.prepare(`SELECT m.*, u.name AS sender_name, u.role AS sender_role,
      (SELECT COUNT(*) FROM read_receipts rr WHERE rr.message_id = m.id AND rr.user_id != m.sender_id) AS read_count
      FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.id = ?`).get(messageId);
    return { ...message, attachment: message.attachment_json ? JSON.parse(message.attachment_json) : null };
  });
```

<details>
<summary>Answer</summary>

`markRead.run(messageId, state.userId, now)` is missing. In the real code it sits between the room update and the select (`server/src/socket.js:63`): the sender's own message is marked read at send time.

Nothing breaks visibly at first, because both read models already exclude the sender. The per-message `read_count` counts receipts where `rr.user_id != m.sender_id`, and the unread count in `getRoomsForUser` filters `m.sender_id != ?` (`server/src/lib/chatService.js:58-69`). What breaks is the receipts table's completeness: until the sender's client next emits `mark_read`, the author has no receipt for their own message, so any feature that asks "who has seen this" from the receipts table alone gets the author wrong. Do not over-claim the audit angle: even in the real code, `read_at` is not a first-read time, because the upsert is `DO UPDATE SET read_at = excluded.read_at` (`server/src/socket.js:13-14`) and every `mark_read` re-marks the room from its first message (`server/src/socket.js:138-142`), overwriting earlier timestamps.

The test to reach for is "successful message broadcasts the committed identity and persists sender and reader receipts" (`test/socket.test.cjs:157`), which asserts both receipts exist.
</details>

## Drill 4: predict the acknowledgement

A socket connects and immediately emits `send_message` with a valid payload for a room it has never joined. What does the client get back, and what is written?

<details>
<summary>Answer</summary>

`{ ok: false, error: 'Join this room with the same demo identity before sending' }`, and nothing is written.

The schema passes, so `onValidated` calls the handler (`server/src/socket.js:118`). `joinedState` looks up `socketState.get(socket.id)`, which is undefined because no join ever bound an identity to this socket, so it returns `null` and the handler rejects before `saveMessage` (`server/src/socket.js:119-121`). "sending requires this socket to have joined the room" (`test/socket.test.cjs:88`) covers it.

Two variations an interviewer will reach for. If the client passed no acknowledgement callback, `reject` emits a `server_error` event instead (`server/src/socket.js:71-74`). And if the socket had joined that room but sent a different `name` than the one bound to the connection, the same rejection fires, because the send handler compares the full identity, not just the user id (`test/socket.test.cjs:188`).
</details>

## Drill 5: predict the failure mode

Two Node processes run this server against the same `chat.db` file behind a load balancer. A customer is connected to process A and an agent to process B, both in room R. The customer sends a message. What does the agent see, and what does the room list say?

<details>
<summary>Answer</summary>

The agent sees nothing in realtime, and the presence count is wrong on both sides.

`io.to(payload.roomId).emit('new_message', message)` (`server/src/socket.js:124`) reaches only the sockets attached to process A's Socket.IO server; there is no adapter sharing the broadcast. The agent's browser will show the message on its next history fetch, which looks like a lag bug rather than an architecture one.

Presence is worse because it is silently plausible. `onlineByRoom` is a plain `Map` in module scope (`server/src/socket.js:8`), so each process counts only its own connections, and `GET /api/rooms` reports whichever process served the request through `getOnlineCount` (`server/src/routes/api.js:57-62`). The room shows one online user on each server and never two. `astraupskill/VERIFICATION.md` names cross-process presence as outside what the tests establish.

The database writes stay consistent, which is the point worth making: SQLite with WAL (`server/src/db/database.js:12`) lets both processes read concurrently and serializes their writes, and the read-through transaction (`server/src/socket.js:134`) is the code that matters when they interleave. Because `db.transaction` opens a deferred `BEGIN`, a commit from the other process between the range read and the first receipt write makes that write fail (`SQLITE_BUSY_SNAPSHOT`) rather than under-mark; the client gets "Unable to complete chat operation" (`server/src/socket.js:82-84`). `.immediate()` on the transaction would take the write lock up front and wait instead.
</details>

## Drill 6: review this diff

A teammate adds a delete-message feature. Find three defects.

```diff
--- a/server/src/socket.js
+++ b/server/src/socket.js
@@
+    socket.on('delete_message', (payload, ack) => {
+      const state = socketState.get(socket.id);
+      db.prepare('DELETE FROM read_receipts WHERE message_id = ?').run(payload.messageId);
+      db.prepare('DELETE FROM messages WHERE id = ?').run(payload.messageId);
+      io.to(payload.roomId).emit('message_deleted', { messageId: payload.messageId });
+      if (ack) ack({ ok: true });
+    });
```

<details>
<summary>Answer</summary>

1. It bypasses `onValidated`, so there is no schema and no try/catch. Every other event goes through it (`server/src/socket.js:75-87`), which parses the payload, answers "Invalid event payload" on a bad shape, and turns a thrown error into a logged failure plus a generic message instead of an unhandled exception on the connection. Here, `payload.messageId` being undefined reaches the database directly.
2. No authorization at all. `state` is read and then never used, so it neither checks that the connection joined the room nor that it owns the message. Every other write handler starts with `joinedState` (`server/src/socket.js:119`, `130`) and the read-through additionally scopes its lookup by `room_id` (line 135). As written, any connected socket can delete any message in the database by id.
3. Two writes and a broadcast with no transaction, and the broadcast is not conditional on anything. The project's rule is the opposite: writes go inside `db.transaction` and the broadcast happens after it returns (`server/src/socket.js:57-68` and `122-126`). Here a failure between the two deletes leaves receipts gone and the message present, and clients are told it was deleted either way.

Worth raising as a fourth point: the receipt delete is unnecessary. `read_receipts.message_id` has `ON DELETE CASCADE` and foreign keys are enabled (`server/src/db/database.js:9` and `58`), so deleting the message removes its receipts. Writing it by hand is not just redundant, it is the more fragile of the two, because it will not be kept in step when another table starts referencing messages.
</details>
