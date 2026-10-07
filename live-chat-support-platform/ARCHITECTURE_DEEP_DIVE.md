# Live Chat Support Platform - Architecture Deep Dive

This document explains the live-chat project in detail: architecture choices, data flow, and a build-from-scratch path for junior developers.

For the current worked implementation, regression evidence, and progressive exercises, read [the detailed upskilling course](astraupskill/README.md).

## 1. Product Goal

Build a real-time support platform with:
- multi-room chat
- typing indicators
- read receipts
- file uploads
- agent dashboard for active conversations
- persistent messages and search

## 2. System Architecture

## 2.1 Components
- Express API (`server/src/server.js` + routes)
- Socket.IO realtime server (`server/src/socket.js`)
- SQLite persistence (`server/src/db/database.js`)
- React client (`client/src/App.jsx`)

All components run in one backend process:
- REST endpoints for CRUD/read models/uploads
- websocket events for realtime collaboration

Why single server:
- easiest local setup
- same origin for API + websocket + static uploads

## 2.2 Data ownership
- SQLite is source of truth for users, rooms, messages, read receipts.
- In-memory maps in socket server are source of truth for *current online presence* only.

This split keeps durable history persistent while keeping presence fast.

## 3. Database Model

Tables:
- `users` (`agent` or `customer`)
- `rooms`
- `room_participants`
- `messages`
- `read_receipts`

Key relationships:
- room has many participants
- room has many messages
- message has many read receipts

Why separate `read_receipts` table:
- supports per-user read status
- avoids mutating message records for each viewer

## 4. Realtime Event Model

### Client -> Server events
- `join_room`
- `send_message`
- `typing`
- `mark_read`
- `watch_as_agent`

### Server -> Client events
- `joined_room`
- `new_message`
- `typing_update`
- `read_update`
- `room_presence`
- `conversation_updated`
- `server_error` (only when a rejected event carried no acknowledgement callback; `server/src/socket.js:71-74`)

Design principle:
- save to DB first, then broadcast authoritative record
- avoids UI seeing messages that never persisted

## 5. REST API Responsibilities

File: `server/src/routes/api.js`

REST is used for:
- session upsert (`POST /session`)
- room creation/list
- message history fetch
- message search
- file uploads
- agent active-conversation read model

Why REST + Socket together:
- websocket is ideal for push updates
- REST is still best for initial load, search, pagination-like reads, and uploads

## 6. Socket Server Responsibilities

File: `server/src/socket.js`

### Presence
- `onlineByRoom: Map<roomId, Map<userId, { user, sockets: Set<socketId> }>>`
- updated on first join for each socket and on that socket's disconnect
- one user remains online until their last socket reference leaves; repeated joins do not emit another presence change
- emitted via `room_presence`

### Message send
1. Validate payload.
2. Require the connection's established demo identity and joined room.
3. In one transaction, insert the message and update room activity.
4. In that same transaction, mark the sender as read for their own message.
5. Query the inserted row with sender/read metadata and commit before broadcasting.
6. Emit `new_message` to room.
7. Emit `conversation_updated` to agents room.

### Read receipts
- `mark_read` takes an `uptoMessageId` cursor.
- server marks the timestamp/rowid range through the target in one transaction, excluding later messages tied at its timestamp.

Why cursor-based mark-read:
- robust against out-of-order deliveries
- simpler client contract than per-message acknowledgements

### Typing indicators
- transient, not persisted
- relayed only to other users in same room

## 7. Client Architecture

File: `client/src/App.jsx`

Single-page structure:
- session entry (choose role + name)
- sidebar (rooms + unread + online count)
- chat panel (message list + composer)
- insights panel (search + agent conversation board)

Key client state buckets:
- identity/session
- room list + selected room
- message cache by room (`messagesByRoom`)
- typing indicators by room (`typingByRoom`)
- search results
- agent active conversations

## 8. Data Flow Examples

### Example A: sending a message with file
1. User picks file.
2. Client uploads via REST `/uploads`.
3. API returns attachment metadata + URL.
4. Client emits `send_message` with text + attachment metadata.
5. Server persists message and broadcasts.
6. All room participants render message.

### Example B: read receipt update
1. Room opened.
2. Client fetches messages via REST.
3. Client emits `mark_read` for latest message.
4. Server marks message range read in DB.
5. Server broadcasts `read_update`.
6. Clients refresh room message view/read counts.

### Example C: agent dashboard refresh
1. Message sent in any room.
2. Server emits `conversation_updated` to `agents` channel.
3. Agent client refreshes active conversation list.

## 9. Build-From-Scratch Plan (Junior-Friendly)

1. Create Express API + SQLite schema.
2. Add room/message REST endpoints (no realtime yet).
3. Add React UI that can create rooms and load messages.
4. Integrate Socket.IO on server and client.
5. Implement `join_room` and `new_message` events.
6. Persist messages on send before broadcast.
7. Add typing events.
8. Add read receipts table + `mark_read` event.
9. Add file uploads (`multer`) + attachment rendering.
10. Add room summaries and unread counts in service layer.
11. Add message search endpoint + UI.
12. Add agent dashboard endpoint + socket refresh hook.
13. Add online presence tracking and display.

## 10. Why Certain Choices Were Made

- SQLite instead of Postgres:
  - lower setup friction for portfolio/local demo
- in-memory presence map instead of DB:
  - presence is highly volatile and low-value to persist long-term
- room summary computed on backend:
  - avoids heavy client-side joins/N+1 calls
- one App component for this size:
  - fastest delivery; can be split into feature modules later

## 11. Common Mistakes to Avoid

- broadcasting unsaved message payloads (can create ghost messages)
- forgetting room membership validation on send (this repo checks that the *socket* joined the room, but `join_room` itself only checks that the room exists: `server/src/socket.js:90`)
- storing typing indicators in DB (unnecessary churn)
- not cleaning online presence on disconnect
- calculating unread counts only client-side from partial cache

## 12. Production-Readiness Upgrades

- authentication/authorization with real identities
- file scanning + object storage (S3/GCS) instead of local disk
- message pagination cursors for very large rooms
- rate limiting and websocket abuse protection
- horizontal scaling with socket adapter (Redis adapter)

### Verified gaps in the current code

- Any session can read any room. Room IDs come back from unauthenticated `GET /api/agent/active-conversations` (`server/src/routes/api.js:118`) and `GET /api/messages/search` (`server/src/routes/api.js:157`); `join_room` then needs only an existing room (`server/src/socket.js:90`) and returns its last 50 messages (`server/src/socket.js:104`). `GET /api/rooms/:roomId/messages` (`server/src/routes/api.js:96`) has no check either.
- Uploads are served as active content. Multer keeps the original extension (`server/src/routes/api.js:26`) and `express.static` serves `/uploads` with a type derived from it (`server/src/server.js:23`), so an uploaded `.html` or `.svg` renders as a page on the API origin. It is low impact today only because that origin holds no credentials.
- Receipt writes grow with room size. Every `mark_read` re-upserts every message from the start of the room through the target (`server/src/socket.js:138-142`), and the upsert overwrites `read_at` (`server/src/socket.js:13-14`), so `read_at` means "last marked", not "first read". The client emits `mark_read` for every incoming message from someone else (`client/src/App.jsx:152-158`), and each resulting `read_update` makes every client in the room refetch messages and rooms (`client/src/App.jsx:187-191`).
- The agent dashboard's last-message subqueries order by `created_at` only (`server/src/routes/api.js:131`, `138`), without the `rowid` tie-break that `chatService.js:53` uses, so tied timestamps can show a different "last message" than the room list.

## 13. File Map to Study

Backend:
- `server/src/server.js`
- `server/src/socket.js`
- `server/src/routes/api.js`
- `server/src/lib/chatService.js`
- `server/src/db/database.js`

Frontend:
- `client/src/App.jsx`
- `client/src/lib/socket.js`
- `client/src/lib/api.js`
- `client/src/styles.css`