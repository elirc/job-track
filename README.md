# Job Application Tracker

Full-stack JavaScript app for tracking job applications with auth, protected routes, validation, CRUD, filtering/sorting, workflow transitions, and dashboard stats.

## Stack
- Frontend: React + Vite + React Router + Zustand + React Hook Form + Zod
- Backend: Node.js + Express + SQLite (better-sqlite3) + JWT auth

## Run
Copy `server/.env.example` to `server/.env` first: the server refuses to start without `JWT_SECRET` (`server/src/server.js:8-10`).

```bash
npm install
npm run install:all
npm run dev
```

- Frontend: http://localhost:5173
- Backend: http://localhost:4000

## Test
```bash
npm test
```

Runs the 4 HTTP-level tests in `test/applications.test.js` (root `test` -> `npm run test --prefix server` -> `node --test ../test/*.test.js`) against a throwaway SQLite directory. Server dependencies must be installed first.

## Demo flow
1. Register a new user.
2. Create applications (default status `applied`).
3. Move statuses with workflow buttons:
   - applied -> interview -> offer/rejected
   - applied -> rejected
4. Filter/search/sort in Applications.
5. View stats and recent updates in Dashboard.

## API endpoints
- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `GET /api/dashboard/stats`
- `GET /api/applications`
- `GET /api/applications/:id`
- `POST /api/applications`
- `PUT /api/applications/:id`
- `PATCH /api/applications/:id/transition`
- `DELETE /api/applications/:id`

## Junior SWE learning course

[Start the detailed Astra upskilling course](astraupskill/README.md): null versus omission, calendar validation and repeat-safe commands, with a codebase map, worked implementation, executable examples, debugging labs, exercises and solution discussions.

`job-tracker-next/` is a copy of this app without those fixes (it still shows the "before" behaviour the course describes); see its `ARCHITECTURE_DEEP_DIVE.md` for the exact differences.
