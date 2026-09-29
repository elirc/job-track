# Test real connections and diagnose the right boundary

The integration suite uses Node's test runner, the actual Socket.IO server and client packages, and real SQLite. It runs from the repository root after both application packages are installed. `createRequire` resolves server dependencies from the server package and client dependencies from the client package. This makes the dependency boundary explicit without adding a second copy of the client package to server dependencies.

## Focus a test by its promise

```powershell
npm.cmd test -- --test-name-pattern="two tabs"
npm.cmd test -- --test-name-pattern="receipt failure"
npm.cmd test -- --test-name-pattern="timestamp"
npm.cmd test -- --test-name-pattern="agent"
npm.cmd run build
```

The test server binds to loopback and port zero. The operating system selects a free port, and real clients connect using websocket transport. Each case creates fresh users/rooms in an asserted in-memory database. After each case, clients disconnect and the test waits for the server-side disconnect event before resetting shared state. The server and database close at the end.

Do not replace those event barriers with “wait 500 milliseconds.” A fixed delay can pass on one machine and fail on another without proving the intended ordering. The helpers register listeners before triggering an action, use bounded timeouts to detect a missing response, and remove listeners after the expected event.

## Presence failure investigation

If closing one tab changes the online count from one to zero while another tab remains joined, inspect which socket IDs are owned by the user entry. If counts grow on every join, inspect whether the same connection is being added more than once. If repeated notifications flood the UI, trace the cycle from room_presence to setRooms to the join effect and back to the server.

The client fix uses the stable room identity list; the server fix makes repeated joins idempotent. Both are useful. Fixing only the browser would leave other clients able to spam duplicate presence changes, while fixing only the server would leave avoidable network traffic.

## Transaction failure investigation

The receipt-failure test injects a SQLite trigger. It does not mock the save function. Inspect message count, room metadata, and emitted events after the failed send. A failed callback with a stored message is an uncertain partial outcome that can produce duplicates when the user retries.

A transaction prevents the selected database partial write. It does not make the acknowledgement durable. If the commit succeeds and the connection drops before the acknowledgement, a retry can still create another message. That is the separate idempotency exercise in the practice chapter.

## Validation and event identity

The malformed-payload test sends null to several event handlers and then proves a valid join/send still works. This catches handlers that destructure before validating or let an exception escape the event callback. The identity tests change user ID, name, or role in a later send and verify no message was stored. Typing is similarly bound to the connection's stored user.

The successful-send test verifies that the broadcast and acknowledgement share the same stored message ID, attachment metadata survives serialization, the sender gets one receipt, and a joined reader adds another. It does not upload a real file; metadata validation and file lifecycle are different test surfaces.

## Browser and REST limits

The suite does not launch React, call the REST session/history/upload endpoints, or test the production server entrypoint. It directly hosts the actual socket module on a test HTTP server. The React build checks compilation and bundling, not effect timing or accessibility. Report those limits rather than renaming a socket integration test an end-to-end product test.

For a browser investigation, inspect connection events, room join completion, current room IDs, and the request that refreshed history. Older HTTP responses can still race newer socket state, and a send acknowledgement can arrive after the user edits the composer again. Those are valuable next tests, not guarantees supplied by the current suite.
