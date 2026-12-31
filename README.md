# NOZ

A private money app for two. Plain JavaScript, no build step, hosted on GitHub Pages from `main` and `/ (root)`.

- `index.html`, `app.css`, `app.js`: the app
- `excel.js`: writes the Excel file (sheets, charts, encrypted copy) and restores from it; loaded only when needed
- `import.js`: reads a MyExpenses CSV file; loaded only when needed
- `avisos.js`: reminders for events; `server/` has the database part (`avisos.sql`) and the function that sends them (`avisos.ts`), both already running in Supabase
- `vendor/`: supabase-js 2.45.4, kept here so nothing loads from other sites
- `tests/`: checks with made-up data against a local Postgres and a fake server (needs `pg` and `playwright`): `run.js`, `more.js`, `excel.js`, `cal.js`, `home.js`, `ev.js`, `import.js`, `avisos.js`; `server.js` checks the function itself with Deno

The key in `app.js` is the publishable key and is meant to be public. Entries are encrypted on the phone before they are saved.
Do not change the encryption settings (salts, rounds, format) in `app.js` or the copy format in `excel.js`: existing data would become unreadable.
