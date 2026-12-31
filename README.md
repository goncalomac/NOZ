# NOZ

A private money app for two. Plain JavaScript, no build step, hosted on GitHub Pages from `main` and `/ (root)`.

- `index.html`, `app.css`, `app.js`: the app
- `excel.js`: writes the Excel file (sheets, charts, encrypted copy) and restores from it; loaded only when needed
- `import.js`: reads a MyExpenses CSV file; loaded only when needed
- `vendor/`: supabase-js 2.45.4, kept here so nothing loads from other sites
- `tests/`: checks with made-up data against a local Postgres and a fake server (needs `pg` and `playwright`): `run.js`, `more.js`, `excel.js`, `cal.js`, `home.js`, `ev.js`, `import.js`

The key in `app.js` is the publishable key and is meant to be public. Entries are encrypted on the phone before they are saved.
Do not change the encryption settings (salts, rounds, format) in `app.js` or the copy format in `excel.js`: existing data would become unreadable.

## notes/

A separate notes app for projects (to-dos, notes, ideas). It shares nothing with NOZ and needs no server: open `notes/index.html` in Chrome or Edge. Notes stay in that browser; use "Save a backup" to keep a copy. Check it with `node notes/test.js`.

Do not publish it under the NOZ address yet: `sw.js` stores any page opened there as NOZ's offline page.
