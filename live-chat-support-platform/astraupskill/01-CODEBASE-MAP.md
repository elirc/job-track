# Follow the message and presence paths

The application combines ordinary REST reads/writes with live socket events. Open [the server entrypoint](../server/src/server.js) first: Express and Socket.IO share one HTTP server, so API requests, upload links, and live events use the same server origin. The entrypoint gives REST room-list handlers access to the socket server's live presence count through `app.locals`.

## Files in reading order

| File | Responsibility | Question to answer |
| --- | --- | --- |
| [Database](../server/src/db/database.js) | Tables, indexes, connection lifetime | Which state survives a normal server restart? |
| [Validation](../server/src/lib/validation.js) | REST and socket input contracts | What happens if a socket payload is null or oversized? |
| [Chat service](../server/src/lib/chatService.js) | User/participant writes and message/room reads | How are message ties ordered? |
| [REST routes](../server/src/routes/api.js) | Sessions, rooms, history, search, uploads | Which caller claims are currently trusted? |
| [Socket handlers](../server/src/socket.js) | Membership, presence, send, typing, receipts | Which effects must happen together? |
| [React App](../client/src/App.jsx) | Session, subscriptions, composer, views | What triggers a join or a refresh? |
| [Integration tests](../test/socket.test.cjs) | Real socket clients and real SQLite | Which defect does each scenario reproduce? |

The database owns users, rooms, participant relationships, messages, and read receipts. Presence lives in maps inside the socket server. A persisted participant means someone has joined a room before; it does not mean they currently have a connected tab. Conversely, an in-memory presence map is not a durable authorization database.

## Trace a successful send

The browser starts a demo session through REST, obtains its rooms, and joins them over the socket. The join handler validates the payload, establishes one identity for that connection, persists participation, joins the Socket.IO room, and returns recent messages. Later, `send_message` validates text/attachment shape and requires the same established identity and joined room.

The save transaction inserts the message, updates the room's activity time, and inserts the sender's own read receipt. It reads back the stored message with sender metadata. After commit, the server broadcasts `new_message` to the room, signals the agent dashboard, and acknowledges the sender. The client clears its composer only after a successful acknowledgement.

An acknowledgement is not proof that every recipient displayed the message. It confirms the server's reported outcome. A disconnected recipient can fetch stored history later. A lost acknowledgement still leaves the sender uncertain, because this version has no client-message idempotency key.

## Trace presence through two tabs

`onlineByRoom` maps room IDs to user entries, and each user entry owns a Set of socket IDs. `socketState` maps each connection to its bound demo identity and joined room IDs. Joining from two tabs creates two references under one user. Closing one tab removes its reference; the user disappears only when no references remain.

The public `onlineUsers` wire representation remains compatible with the original string descriptors. Internally, the implementation no longer parses those strings to decide ownership. This distinction prevents a display format from becoming the identity model.

## Trace reads and browser effects

Message history queries sort by timestamp and then SQLite rowid, using rowid only as a local tie-breaker. Read-through uses the same timestamp/tie boundary so that a later message in the same millisecond is not marked read accidentally. The existing timestamp-only history pagination parameter is still limited; designing a complete cursor is an exercise.

The browser now derives a stable room-ID key for its join effect. Presence updates may replace room objects, but unchanged IDs do not trigger a join loop. Reconnection changes the connection flag and causes rejoining. A joined-room ref prevents read/send actions from racing ahead of membership.

Finally, inspect the room summary queries. One browser request returns summaries, but the server still runs per-room SQL queries for last-message and unread counts. The updated source comment says that accurately. Reducing HTTP round trips and eliminating database N+1 queries are separate improvements.
