# Tutor Maksudova — maksudova.com

Online math tutoring site for Dilobar Maksudova (Grades 1–8 and Algebra 1).

- Static site: everything lives in `index.html`, plus icons, images and `sw.js`.
- Hosting: Cloudflare Pages (project `maksudova`), deployed automatically from the `main` branch.
- Data: Firebase (project `tutor-maksudova`). The Firebase web config in `index.html` is public by design; service-account keys and the Telegram bot token are **never** stored in this repository.

## Cloudflare Pages settings

| Setting | Value |
|---|---|
| Production branch | `main` |
| Framework preset | None |
| Build command | *(empty)* |
| Build output directory | `/` |

After every change, bump `const CACHE` in `sw.js` so visitors get the new version.

## Teacher panel speed

- `Quick.<read>()` (the SPEED block in `index.html`) draws a screen at once from the last known value and refreshes it quietly. Use it only for drawing. A record that is changed and saved back must be read with `Store`.
- Redrawing the open tab replaces only its content and keeps the scroll position (`tabBody()`).
- `/api/db/getmany` reads up to 80 documents in one request; single reads made at the same moment are joined automatically.

## Lesson room (video lessons)

- `room.js` and `room.css` are loaded only when a lesson opens. After changing either one, also raise `ROOM_V` in `index.html`.
- Picture, sound, board and shared activities go straight between the two browsers. `/api/room/*` only helps them find each other.
- Optional relay for strict networks (schools, offices): create a TURN key in Cloudflare (Realtime, TURN Server) and add `TURN_KEY_ID` and `TURN_KEY_API_TOKEN` to the Pages project's variables, the token as a secret. Without them, lessons still work on ordinary home networks.

## Question levels

In practice, levels 1, 2 and 3 mean questions with one, two and three steps. The code is the `@@STEPS` block in `index.html` (`TM.setSteps`). It builds the extra steps from the skill's own questions, so new skills get levels without extra work. Skills it cannot handle (mostly picture choices for Pre-K and Kindergarten) fall back to easier and harder versions. The SAT practice sets are left as they are.

## Figures for geometry questions

Every geometry question that comes as words only gets a drawing with the measurements from its own text. The code is the `@@FIGURES` block in `index.html`. It reads the question (never the answer), finds the first rule that fits, and puts the drawing into `q.vis`, so practice, quizzes, worksheets, the SAT sets and the 2- and 3-step questions all show it. What is asked for is marked `?`. When the answers are names of shapes, each answer gets a small drawing instead.

A new kind of geometry question needs one new rule: `R("pattern", function(m){ return ...; })`, where `#` stands for a number, `@` for a unit and `¶` for a point like (3, −2). If no rule fits, the question simply has no figure.

## Integer number lines and tiles

`intLine()` (next to `G.kInt6` in `index.html`) draws the number line for the integer skills. Tapping it marks a number (see NUMBER LINE MARKS); the marks are only the student's notes. A question with `drag` shows tiles to drag into order in practice; in quizzes and on paper the same question is multiple choice.

## Moon Hop (skip counting game)

`moonhop()` in the `@@PLAY` block of `index.html`, styles `.mh-*`. It is drawn with page elements and moved with `element.animate`, not a canvas, so the lesson room can mirror it smoothly. The stage must not scroll: keep `overflow:clip` on `.mh`.
