# Solution reasoning and review guidance

Read this after attempting the exercises. A useful solution explains the failure it prevents and the evidence that would detect a regression. There is rarely one magic library call that supplies every guarantee.

## The presence model the A1/A2 exercise describes

Compare your paper model with the delivered one, `server/src/socket.js:24`. A room holds one entry per *user*, each carrying a `Set` of socket IDs; the user disappears from the room only when that set empties, and the room map entry disappears when the last user leaves.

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

## Presence across rooms and tabs

Model the expected state on paper before coding the test. For example, user A has sockets A1 and A2 in room X; user B has B1 in X; A2 also joins Y. X should count two users and Y one. Closing A1 leaves both counts unchanged. Closing A2 removes A from both rooms, leaving X with B only and Y empty.

Register a server-side disconnect listener before disconnecting the client. Await that event, then inspect public counts or the emitted presence update. Avoid reading immediately after a client disconnect call and assuming the server has already processed it. The distinction between local intent and remote observation is the point of this exercise.

## Complete cursors

Choose a persisted ordering rule first. A dedicated immutable sequence can provide a clear order within a room. Alternatively, a timestamp plus a stable unique tie-breaker can work if its comparison and pagination rules are defined consistently. Encode both parts in the cursor and validate them; do not accept arbitrary SQL fragments from a cursor string.

For descending pages, select records strictly before the cursor in the complete ordering. Reverse only the selected page for ascending display if that is the UI contract. Test several equal timestamps with page size two, then concatenate pages and verify no missing or repeated identities. Include an empty page and a cursor that references the wrong room.

## Idempotent sends

Store a scoped client-message key under a unique constraint. On a matching replay, return the saved record, including its original server ID and timestamp. Compare text and attachment identity according to explicit normalization rules. If absent text and empty text are equivalent, normalize before comparison; do not silently treat different attachments as the same request.

The browser should create the key for a logical submission, retain it while the outcome is uncertain, and create a new one for a new submission. Generating a new key on every retry defeats deduplication. Reusing one key for every message prevents legitimate new messages. A database conflict path must distinguish a valid replay from a changed-payload conflict.

## Merging browser state

A history response is a snapshot taken at some point; it can be older than a message already received over the socket. A simple replacement of the room array can erase that newer message. One approach tracks request generations and merges messages by stable ID while preserving records known to be newer. Another uses a query/cache abstraction with explicit invalidation and merge rules. Whichever approach you choose, write the ordering contract before the hook code.

For the composer, capture the submitted draft or a submission generation. Clear only that submitted version after acknowledgement. If the user has typed a different draft while waiting, preserve it. Test this with controlled completion of the acknowledgement, not a stopwatch. Switching users should invalidate pending work associated with the previous identity.

## Room summaries

A single HTTP request is not the same as a single database query. The existing implementation loops over rooms and queries last-message and unread counts. A grouped query, correlated subquery strategy, or precomputed summary can reduce work, but measure the actual query plan and dataset rather than assuming a longer SQL statement is faster.

Protect empty-room behavior and unread semantics. Sender-owned messages should not increase that sender's unread count. A read receipt should affect only the matching user/message relationship. Add stable ordering for tied latest-message timestamps so results do not change unpredictably between requests.

## Trusted access and uploads

The current demo identity is chosen by the client. Requiring it to remain consistent on one connection does not stop a different connection from claiming another identity. A production design authenticates the request or handshake, derives user and role on the server, and checks room access before reading or mutating state.

Uploaded metadata should reference a server-owned file record associated with the authenticated uploader and intended conversation. A path-shaped string is not proof of ownership or existence. Define cleanup for files uploaded successfully but never attached to a committed message, and define what happens if message persistence fails after upload. Database and object/file storage writes do not automatically share a transaction.

## Review readiness

Ask whether you can explain: the owner of each state value, the lifetime of a connection, the scope of an identity, the complete ordering rule, the effects that commit together, the uncertain retry outcome, and the tests that support those claims. A strong mid-level review also identifies which transport and deployment environments were not exercised. Use missing answers to choose your next exercise rather than declaring the project finished because the happy path works.
