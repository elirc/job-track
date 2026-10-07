# Practice toward mid-level web application ownership

These exercises are proposed extensions. Attempt a small design and test first, then consult [the solution reasoning](06-SOLUTIONS-AND-REVIEW.md). Keep a review note for each exercise describing the user-visible behavior, the invariant, the evidence, and the remaining limitation.

## Warm-up: confirm the gaps before designing fixes

These need no install. Run them from `live-chat-support-platform/`.

- **Goal:** count the surface you are about to protect. **Check:** `grep -cE "^(router|app)\.(get|post)\(" server/src/routes/api.js server/src/server.js` prints `api.js:7` and `server.js:1` (seven API routes plus health), and `grep -c "onValidated('" server/src/socket.js` prints `5` (the client-to-server events).
- **Goal:** find where room access is decided for sockets (input for exercise 6). **Check:** `grep -n "if (!getRoom" server/src/socket.js` prints line `90`: existence is the only condition on `join_room`.
- **Goal:** find every latest-message query that lacks the tie-break (input for exercises 2 and 5). **Check:** `grep -n "ORDER BY m.created_at DESC" server/src/routes/api.js server/src/lib/chatService.js` shows `chatService.js:53`, `99` and `114` ending in `m.rowid DESC`, while `api.js:131`, `138`, `179` and `197` do not.

## 1. Extend the presence scenario

Add a test with two users, three tabs, and two rooms. One user has two tabs in the first room and one tab also joins the second room. Close connections in different orders.

Acceptance: each room counts unique users correctly; closing one socket changes only the rooms it joined; repeated joins do not add duplicate references; all maps become observably empty after the last disconnect. Test public counts and notifications rather than reaching into the private maps. Explain why two sockets with the same user ID count once even if their network connections are independent.

## 2. Define a complete message cursor

The existing history endpoint accepts a timestamp-only `before` parameter. That can skip messages sharing the boundary timestamp. Design a cursor that represents the complete ordering position using a stable persisted sequence or an explicitly defined pair of fields. Validate the cursor and its room scope.

Acceptance: inserting many messages with identical timestamps and fetching small pages returns each message exactly once in the expected order; invalid cursors are rejected; a cursor from another room cannot silently expose unrelated data; restart/migration behavior is documented. Do not expose an internal rowid as a permanent public contract without understanding its lifecycle.

## 3. Add idempotent message sends

A sender loses the acknowledgement after the server commits. Add a client-message ID scoped to the conversation and sender. Store it with the normalized payload and use a database unique constraint to coordinate competing requests.

Acceptance: matching retries return the original message ID and do not append another message or sender receipt; changed text or attachment under the same scoped key rejects; the same key in another scope is independent; concurrent retries resolve to one saved record. Explain when the browser creates a new key and when it must reuse the previous one.

## 4. Repair overlapping browser state updates

Create a controlled test where an HTTP history request starts, a new socket message arrives, and the older history response completes afterward. The new message must remain visible. Also test a send acknowledgement arriving after the user has typed additional text.

Acceptance: stale history does not erase a newer message; deduplication uses stable message identity; acknowledging one submission does not clear a different draft; user switching cannot publish an old user's response into the new session. Consider request generations, merging by identity, and cancellation. State which events are authoritative for each field rather than sprinkling cancellation calls throughout the component.

## 5. Optimize the room-summary read model

The room list returns all summaries in one HTTP response but performs per-room SQL for the latest message and unread count. Replace that pattern with a bounded number of queries or a justified precomputed read model.

Acceptance: the output matches the existing contract for empty rooms, unread messages, sender-owned messages, and timestamp ties; query count does not grow linearly with room count; the query plan and indexes support the chosen design. Preserve correctness before measuring speed, and use enough realistic rows to expose the difference.

## 6. Establish trusted access and file lifecycle rules

Design authentication that supplies a trusted user identity. Apply room membership/ownership checks to socket joins, history, search, room lists, uploads, and the agent dashboard. Keep role assignment under trusted server control. Then define how uploaded files become associated with messages and how abandoned uploads are cleaned up.

Acceptance: another customer cannot join or read a private room; an untrusted role parameter cannot unlock agent data; a sender cannot reference someone else's file; rejected sends do not leak orphan files indefinitely; missing files and oversized uploads produce usable errors. Test HTTP and socket paths, because protecting only one transport leaves the other exposed.

The final capstone should include a small operational note: persistence, backups, schema migration, reconnect behavior, rate limits, and the evidence required before real users rely on the feature. This is how a CRUD project becomes an exercise in ownership rather than a collection of isolated handlers.
