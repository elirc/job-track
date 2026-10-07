# Live Chat Support Platform

Multi-room real-time support chat with typing indicators, read receipts, file uploads, agent-facing active conversation dashboard, persistent storage, and message search.

Start the detailed [live-state and CRUD upskilling course](astraupskill/README.md) for source walkthroughs, worked repairs, real connection tests, exercises, and review guidance.

## Stack
- Frontend: React + Vite + Socket.IO client
- Backend: Express + Socket.IO + SQLite (`better-sqlite3`) + Multer

## Features
- Multi-room chat (`customer` or `agent` sessions)
- Typing indicators per room
- Read receipts (`Read by N`)
- File uploads (images/files) and attachment rendering
- Agent dashboard showing all active conversations
- Message persistence in SQLite
- Message search (all rooms or current room)

## Local Run
```bash
npm ci
npm run install:all
npm run dev
```

- Client: `http://localhost:5176`
- API: `http://localhost:4200`
- Health: `http://localhost:4200/api/health`

## Environment
Server: `server/.env`
```env
PORT=4200
CLIENT_ORIGIN=http://localhost:5176
```

Client: `client/.env` (optional)
```env
VITE_API_URL=http://localhost:4200/api
VITE_SOCKET_URL=http://localhost:4200
```

## Core API
- `POST /api/session`
- `GET /api/rooms?userId=<uuid>&role=agent|customer`
- `POST /api/rooms`
- `GET /api/rooms/:roomId/messages`
- `GET /api/agent/active-conversations`
- `GET /api/messages/search?q=...`
- `POST /api/uploads`

## Socket Events
- Client -> Server: `join_room`, `send_message`, `typing`, `mark_read`, `watch_as_agent`
- Server -> Client: `joined_room`, `new_message`, `typing_update`, `read_update`, `room_presence`, `conversation_updated`, plus `server_error` when a rejected event carried no acknowledgement callback

## Repeatable checks and demo boundaries

After installing both packages, run `npm test` at the root for the 14 real Socket.IO/SQLite integration tests in `test/socket.test.cjs`, then `npm run build`. Tests select `CHAT_DB_PATH=:memory:` before importing the database and never open the normal `server/data/chat.db`.

Presence tracks every socket reference under a unique user. Repeated joins do not emit duplicate presence changes. Send, typing and read events require the connection's established demo identity and joined room. Message, room timestamp and sender receipt writes commit together before broadcast. Tied timestamps use a local ordering tie-breaker for read-through behavior.

These are demo consistency rules, not real authentication. REST identity/role claims, private-room access, search, agent data and uploads still need a trusted authorization model. Attachment metadata validation does not establish file ownership or existence. See the course verification record for executed checks and the exercises for proposed improvements.
