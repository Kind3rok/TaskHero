# TaskHero

A Russian-language habit tracker with RPG rewards, built as university coursework.
Version 1.2 adds a live seven-day chart, habit streaks and a temporary demo profile.

## Run locally

Use Node.js 24+ with npm. In the directory containing package.json run

```sh
npm ci
npm test
npm start
```

Open [TaskHero](http://127.0.0.1:3012) and select **Открыть демо**.
Stop the server with Ctrl+C.

## A 30-second walkthrough

1. Under **Задания**, press **+** beside **Читать 20 минут**. The second check-in
   completes today's goal, earns XP and coins, and extends the streak to seven days.
2. Open **Достижения** to see **В ритме** and the updated seven-day chart.
3. In **Магазин**, buy an avatar or change the accent under **Темы**.
   The moon button independently switches between light and dark modes.
4. Sign out with **Выйти**. The next demo starts with a fresh sample week.

## How progress works

- Habits earn rewards once the daily target is reached. A streak survives until
  a full calendar day is missed. Daily tasks can be limited to selected weekdays.
- One-off tasks stay complete. Click a title to edit it or remove a task.
- Easy, medium and hard tasks earn 5, 10 and 20 XP. Boosts double XP or coins for 24 hours.
- The chart counts completed goals for today and the previous six days in server local time.
  Removing a task keeps its historical totals.

## Implementation

- Plain JavaScript, responsive CSS and local SVG artwork in public/.
- Express 5 API, Node.js built-in SQLite, scrypt password hashing and temporary
  server-side sessions. Catalog data lives in shop.json.
- test.js exercises Express routes against in-memory SQLite without opening a port.
- The local server binds to 127.0.0.1. This is a portfolio demo intended for local use.

## Data

Registration creates a persistent local profile. Sessions expire after 24 hours
or a restart. Demo profiles use sample data. They are deleted on sign-out,
during cleanup after one hour, or when the server restarts.
The application creates local.db automatically. Do not commit the database or node_modules.
