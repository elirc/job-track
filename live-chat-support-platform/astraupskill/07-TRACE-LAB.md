# Trace lab: a message across multiple connections

This lab has an automated path that was executed during verification and a manual browser path for your own exploration. The automated path uses real socket connections but does not open React. Keep that distinction clear when writing your results.

## Automated connection trace

From the root, after installing server and client dependencies:

```powershell
npm.cmd test -- --test-name-pattern="two tabs"
npm.cmd test -- --test-name-pattern="successful message"
npm.cmd test -- --test-name-pattern="timestamp"
```

Open [socket.test.cjs](../test/socket.test.cjs). The test imports the server's Socket.IO package and the client's Socket.IO package through their own package locations. It starts a local HTTP server on port zero, attaches the actual socket handlers, and connects actual clients over websocket transport. The database connection is asserted to be `:memory:` in the `before` hook, ahead of any test (`test/socket.test.cjs:52`).

In the two-tab case, both connections join as the same demo user. Predict the visible count after each action: first join gives one, second join remains one, first disconnect remains one, last disconnect gives zero. The test waits for the server-side disconnect before checking, because closing a client connection and processing that closure remotely are separate events.

In the successful-send case, a second demo identity joins as a reader. The sender sends text and valid local-style attachment metadata. The test compares the message ID in the sender's acknowledgement with the recipient's broadcast, checks the stored sender, then verifies receipt count before and after the reader marks the message read. No physical file is uploaded in that test.

## Inspect the timestamp boundary

The receipt test creates three messages with exactly the same timestamp. It marks through the second message. The expected receipt set contains the first two IDs, while the third stays unread. The latest-two history read should return the second and third in display order.

At a breakpoint or while reading the query, compare the target's timestamp and local rowid. Explain why `created_at <= target_time` is too broad, and why adding only a LIMIT would not define the correct read-through boundary. Then design the corresponding older-history cursor as an exercise; the current HTTP pagination parameter still contains only a timestamp.

## Manual browser exploration

Start a disposable server with memory storage in one terminal:

```powershell
$env:CHAT_DB_PATH = ':memory:'
npm.cmd start --prefix server
```

Start the client in another terminal with `npm.cmd run dev --prefix client`, then open its port 5176 URL. Create a customer demo session and a room. Open another tab in the same browser profile so local storage provides the same demo user, and open the same room. The room should count that user once. Close one tab and verify the other remains online.

For two distinct people, use a separate browser profile or a private window and choose another demo session. Remember that the current private-room authorization model is not implemented; this is a controlled learning setup. An agent demo session can discover conversations through the existing dashboard.

Send a message, inspect its acknowledgement and new_message event, then inspect a reader's read_update. Switch users and observe a disconnect followed by a new connection and room joins. During a reconnect, the composer should wait until the selected room has joined. This manual browser flow was not executed as part of the recorded checks; use it to build your own browser test.

## Failure trace

Run the receipt-failure test and inspect the injected SQLite trigger. It aborts the sender receipt insert after the save operation has attempted earlier writes. The expected failed acknowledgement must be accompanied by no stored message, unchanged room metadata, and no broadcast. Those state assertions distinguish a useful rollback test from a test that merely checks an error string.

Stop the disposable server when finished. Its memory state disappears. Remove only the `CHAT_DB_PATH` environment variable in that terminal before a later normal file-backed start. Do not substitute your ordinary chat database into the regression fixture.
