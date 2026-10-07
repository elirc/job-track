# Live chat: own a stateful CRUD feature

This course uses the actual support-chat application to teach engineering beyond individual CRUD endpoints. You will work with users, rooms, participants, messages, read receipts, presence, and browser reconnection. A message can be stored successfully while its acknowledgement is lost; one user can own several tabs; two messages can share a timestamp. Those cases make this small project useful preparation for mid-level web application work.

Begin with basic JavaScript, React state/effects, HTTP, and relational tables. You do not need to be a networking specialist. Read the code in the order below, predict behavior before running tests, and keep a notebook of assumptions that turned out to be wrong. The goal is independent reasoning about the feature, not memorizing Socket.IO method names.

## Before you start

Do `restaurant-kitchen-display-system` (transactions, outbox) and `task-queue-system` (dispatch intent, acknowledgement loss) first; this course assumes both. Node 22 (`.nvmrc`).

## Course route

| Chapter | Your evidence |
| --- | --- |
| [Codebase map](01-CODEBASE-MAP.md) | Trace a message through UI, socket handler, database, broadcast, and receipt |
| [Concepts](02-CONCEPTS.md) | Explain connection identity, user presence, transactions, ordering, and trust |
| [Worked repairs](03-WORKED-CHANGE.md) | Describe six reproduced defects, a seventh found later, and why their fixes work |
| [Testing and debugging](04-TESTING-AND-DEBUGGING.md) | Run real client/server tests and inspect state after a failure |
| [Practice](05-PRACTICE.md) | Complete progressively independent changes with acceptance criteria |
| [Solutions and review](06-SOLUTIONS-AND-REVIEW.md) | Compare your tradeoffs and evidence against a review rubric |
| [Trace lab](07-TRACE-LAB.md) | Follow multiple tabs, a message, and a read-through boundary |
| [Verification](VERIFICATION.md) | Know which checks ran and which remain proposed |

## Reproduce the setup

Use Node 22 and the repository's committed lockfiles. From the root:

```powershell
npm.cmd ci
npm.cmd run install:all
npm.cmd test
npm.cmd run build
npm.cmd run dev
```

Non-Windows shells (macOS, Linux, WSL) use the same commands without the `.cmd` suffix.

The root process runner needs its own install. `install:all` now performs locked installs in both server and client. The integration tests intentionally load the real Socket.IO server package from the server install and the real client package from the client install; install both before running the root test command. No new testing framework dependency was added.

The browser defaults to port 5176 and the server to 4200. HTTP and socket base URLs are separate client environment values. The server's ordinary database remains `server/data/chat.db`. Tests set `CHAT_DB_PATH=:memory:` before the database module is imported, assert that choice, and discard their own state afterward. Your normal chat history is not a test fixture.

## Start the trace lab from an empty database

`server/data/` is gitignored, so `chat.db` is never committed, but a local one carries whatever your last session left. Run `npm run reset:db` (deletes `chat.db` and its `-wal`/`-shm` files; the server recreates the schema on start) before `07-TRACE-LAB.md`, so the sequence numbers and presence counts you record are yours.

## Delivered behavior and boundaries

Presence now counts a user until their last joined socket disconnects. Repeating a join does not emit another presence change. A connection binds one demo identity, and send/typing/read events must match its joined room state. Socket payloads are validated before use. Message insertion, room timestamp update, and the sender's read receipt commit together. Read-through logic distinguishes messages sharing a timestamp. Client room subscriptions depend on stable room IDs and reconnect state; switching users disconnects the old socket, and read/send actions wait for room membership.

These consistency checks do not establish real authentication. The existing REST session endpoint accepts caller-chosen identity and role, room joining is not a private-room authorization policy, and REST history/search/uploads still need ownership enforcement. Attachment metadata validation does not verify file ownership, existence, or safety. Use only disposable demo data until the appropriate product requirements are implemented. The course's advanced exercises address those concrete gaps rather than describing them as completed features.
