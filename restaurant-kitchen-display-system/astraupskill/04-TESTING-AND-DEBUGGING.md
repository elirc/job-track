# Testing and debugging with observable evidence

The delivered test suite uses Node's built-in test runner, actual Express routes, and actual SQLite. It needs no new test framework dependency. From the root, `npm.cmd test` delegates to the server suite. Test files run serially because the route suite intentionally shares one disposable database connection and resets it between cases.

## Without `.cmd`

```bash
npm ci && npm run install:all
npm test            # server tests, KDS_DB_PATH=:memory:
```

## Run the smallest useful scenario

```powershell
npm.cmd test --prefix server -- --test-name-pattern="explicit false"
npm.cmd test --prefix server -- --test-name-pattern="rolls back"
npm.cmd test --prefix server -- --test-name-pattern="entrypoint"
npm.cmd run build --prefix client
```

Read the failure before changing code. If the false-query test receives zero orders instead of one, inspect the parsed query value and the SQL filter. If the partial-order test receives queued instead of in_progress, inspect child counts and decision order. If a rollback test finds a changed row, locate the first write outside the transaction rather than weakening the snapshot assertion.

## Understand the fixture's safety boundary

The route test sets `KDS_DB_PATH=:memory:` before importing the database module and asserts the opened connection's name. Import order matters in CommonJS: a required module is cached, and changing an environment variable afterward does not recreate an existing connection. Each test clears only its isolated tables and resets menu availability. Normal application data is not copied into this test database.

The tests bind HTTP to `127.0.0.1` and port zero, letting the operating system choose an unused port. They close the server and database at the end. The startup test launches its own process, also with a memory database and ephemeral port, and terminates only that child. A test that leaves timers or listeners running can make a passing assertion appear to hang; resource cleanup is part of test correctness.

## Inspect all effects of a failure

An operation can affect a primary row, child rows, aggregate values, audit records, and emitted notifications. The four mutation rollback cases compare the relevant tables and verify no notification. They deliberately inject failure at the audit insert using a database trigger. A mocked `transaction()` returning an expected value would not prove rollback behavior.

The trigger is removed before the next case. Its event name comes from fixed test cases, not a user request. Production queries bind user values as parameters. Distinguish controlled test SQL from a pattern you would safely expose in a request handler.

An HTTP error does not imply rollback automatically. Express can return 500 after earlier SQL statements have committed. The transaction must encompass the intended business operation, and the test must inspect state after rejection. This lesson transfers to billing records, shipping updates, booking systems, and multi-table admin workflows.

## Follow a stale screen systematically

First inspect whether the mutation response succeeded. Then query the order directly. If the database-backed read is correct but the screen is stale, inspect the socket connection, incoming `kds_event`, debounce timer, and subsequent API reads. The current UI reloads several endpoints in parallel; those responses are not one database-wide snapshot and can finish out of order across overlapping refreshes.

The fallback poll can repair missed notifications, but it is not an excuse to ignore repeated network errors. A future request-generation guard or cancellation strategy should keep an older refresh from replacing newer state. Test that with controlled promises or a browser tool that can delay requests; avoid arbitrary sleeps as the main proof.

## Be precise about test coverage

The production build proves the React code bundles successfully. The startup check proves the actual server serves health and the Socket.IO polling handshake. The route suite proves selected workflow, validation, transaction, and foreign-key behavior. None of those checks opens the browser, exercises a real restaurant shift, demonstrates file-database restart recovery, or verifies cross-process state-transition concurrency. Use [the verification record](VERIFICATION.md) as a model for reporting those limits plainly.
