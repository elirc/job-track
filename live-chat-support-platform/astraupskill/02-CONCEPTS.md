# Concepts: identity, ownership, atomicity, and ordering

## A person is not a connection

Suppose Taylor opens two tabs in one room. There is one logical demo user and two socket connections. A Set containing only Taylor's user descriptor can answer whether Taylor is present, but it cannot explain which tab owns that presence. Deleting Taylor when either tab disconnects makes the count wrong.

The repaired model stores `room -> user -> socket IDs`. Joining adds a reference. Disconnecting removes only that socket's reference. The visible count is the number of users with at least one reference, not the number of open connections. This reference-counting idea transfers to shared subscriptions, resource ownership, and collaboration indicators.

Repeated joins are another ownership case. Joining the same room twice from one socket should not create a second reference or another presence-change event. The client previously reacted to presence by replacing room state, and its room-state effect joined again. Server idempotence and a stable client dependency now break that feedback loop at both boundaries.

## Consistency is different from authentication

A connection now binds its first accepted demo user ID, name, and role. Later send events must match, and the connection must have joined the target room. Typing uses the stored name rather than trusting a new name field. These rules prevent one connection from casually switching identities mid-session or sending unrelated room events without joining.

They do not prove who the person is. The REST session endpoint still accepts caller-generated identity and role. A caller can create an agent demo session, and joining an existing room still materializes participation. Real private-room authorization requires a trusted identity provider and a separate rule about who may join, read, search, upload, or watch agent information. Do not describe a shape check or connection consistency check as authentication.

## Validate before destructuring or mutating

A socket event is untrusted input just like an HTTP body. Destructuring `({ roomId })` in a handler parameter can throw immediately when the event payload is null. The common socket wrapper now parses the entire payload with Zod before the handler reads it, and catches operational failures without exposing database details to the client.

Text is trimmed and limited to 8,000 characters. A message needs text or attachment metadata. Attachment URLs must match the local upload-style path contract, and metadata has bounded name, type, and size fields. These checks prevent malformed shapes from reaching SQL; they do not establish that a referenced file exists or belongs to the sender. Validation and resource authorization are separate layers.

## Commit all parts of a message

Saving a message means more than inserting its content. The room's activity timestamp and the sender's receipt explain that same successful action. If the receipt insert fails after the message row was committed, the client can receive an error even though a message remains stored.

The new transaction groups those writes. A test injects a real SQLite failure at the receipt insert, then checks that the message count and room row are unchanged and no message is broadcast. Sending a socket notification after commit prevents a ghost success for rolled-back state. It still does not guarantee delivery to every peer or make a retried send idempotent.

## Timestamps are not unique sequence numbers

Two messages can share a millisecond. A read-through rule using only `created_at <= target.created_at` would include messages inserted later at that same timestamp. The repair adds a local rowid tie-breaker to history ordering and the receipt boundary.

For target `(time=T, sequence=42)`, earlier messages satisfy `time < T`, or `time = T and sequence <= 42`. Message 43 at the same time remains unread. This is the same reasoning needed for stable pagination: the ordering must distinguish ties. Rowid is an internal SQLite mechanism here, not a portable public cursor or a guarantee about cross-database migration. The practice chapter asks you to design a durable message-order contract explicitly.

## Glossary

*Presence reference*: the count of open connections behind one user; the user is present while it is above zero. *Connection identity*: the user a socket was bound to at join; it cannot be changed by a later payload. *Ordering barrier*: the rule that a message is broadcast only after its transaction committed. *Read-through*: marking every message up to a target as read in one operation. *Tie-breaker*: `rowid` deciding order between messages with the same `created_at`. *Ack*: the callback that tells the sender whether the server accepted the event. *Idempotency key*: a client-chosen id that makes a retried send safe (practice exercise). *Cursor*: the (timestamp, rowid) pair a page continues from. *Receipt*: the `read_receipts` row for one user and one message. *Room*: the conversation a socket joined; also the broadcast target. *Agent room*: the `agents` broadcast group for staff notifications. *Validation before mutation*: parsing the payload with the schema before any state changes. *Committed state*: what a transaction has made durable; the only thing the server broadcasts. *Range read*: the query that selects the messages a read-through covers. *Backdated message*: a row whose `created_at` is earlier than its commit time; the reason the range read belongs in the transaction. *Demo identity*: the name/role pair used instead of authentication in this project. *Attachment policy*: allowed URL schemes and size for message attachments. *Reconnect*: a new socket for the same identity; presence must not double-count it. *WAL*: SQLite's write-ahead log, the `-wal`/`-shm` files next to `chat.db`. *Reset*: `npm run reset:db`, an empty database for the trace lab.

