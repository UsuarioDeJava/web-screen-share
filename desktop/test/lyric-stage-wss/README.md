# Lyric Stage WSS — development

What is not part of the wallpaper itself (`desktop/wallpapers-builtin/lyric-stage-wss/`, packed with the app): the generator of its `project.json` and the tests. Nothing here is packed. Run everything from the repository root.

| File | Purpose |
|---|---|
| `build-project.js` | Generates the wallpaper's `project.json` from `js/settings.js` (including the "My image" file picker) |
| `i18n-check.js` | Language check (quick, no browser) |
| `run.mjs`, `tests.html` | Browser test suite |
| `room.html`, `room-check.mjs` | The wallpaper in a fake room of Web Screen Share: a page to try it, and the check with screenshots |

**No real lyrics, anywhere:** not in the tests, fake responses, demos, comments or screenshots. Tests use invented lines only ("First test line", "The second line comes in"…). Real lyrics only ever reach the wallpaper at runtime, from lrclib.net.

## The room of Web Screen Share

`room.html` loads the wallpaper as the app does (its `index.html` in a sandboxed frame, with `window.wssHost` and `window.wssRegisterLayoutListener` given before it runs) and draws a fake room over it: the top of the room, the pinned bars, the streams, the "nobody is streaming" text, the "now playing" band. It plays an invented song (the console demo, `Lyric.debug.demo()`), so it works offline. A button for each situation: nothing, chat pinned, people bar pinned, 1 stream in the middle, 2 or 4 streams, 4 streams with the chat, a narrow strip left beside a stream, the "now playing" band, and the chat opening in the middle of a line (two notices 0.25 s apart, as the app sends them). `?scene=<name>` opens one, `?outside=1` loads it as outside the app, `?clean=1` hides the buttons.

```bash
node desktop/test/lyric-stage-wss/room-check.mjs --serve   # then open the address it prints
node desktop/test/lyric-stage-wss/room-check.mjs           # every situation, with screenshots
node desktop/test/lyric-stage-wss/room-check.mjs uma faixa # some of them
```

`room-check.mjs` uses Playwright's Chromium (in the cloud it is already installed). For each situation it plays four lines, samples what shows six times while each comes in, and fails when a word, a card or a message shows over what covers the wallpaper or out of the free area (or when nothing shows although there is room). `troca` opens the chat in the middle of a line, `fora` checks the wallpaper outside the app. The screenshots go to `shots/` (not committed).

## Tests

The browser suite drives a headless Google Chrome (`C:/Program Files/Google/Chrome/Application/chrome.exe`) and needs Node 22+.

Run them after changing the wallpaper. The browser suite is heavier (software rendering); the language check is not.

### Languages (quick, no browser)

```bash
node desktop/test/lyric-stage-wss/i18n-check.js
```

Every `js/lang/<code>.js` must have every English text, only known keys, and keep the parts that are not translated (`LYRIC1:`, the M and Esc keys, Wallpaper Engine, lrclib.net, the `C:\Windows\Web\Wallpaper\Windows\img0.jpg` path), and the "Before the music" note must name **My image** exactly as that language's choice reads. It also checks language detection (Wallpaper Engine `zh-chs`/`nb-no`, browser `zh-Hant-HK`, underscore spellings like `pt_br`…), the pt-pt → pt fallback, right-to-left Arabic, and regenerates `project.json` to check the Wallpaper Engine panel gets every locale and the "My image" file picker.

### Browser suite

```bash
node desktop/test/lyric-stage-wss/run.mjs
```

It runs the Windows Chrome at its default path; elsewhere, point `CHROME` at a Chrome or Chromium binary (e.g. `CHROME=/usr/bin/chromium node desktop/test/lyric-stage-wss/run.mjs`).

Serves the repository on port 8765 and loads `tests.html` in browser mode and in Wallpaper Engine mode (`?we=1`, with fake Wallpaper Engine audio, media and property listeners registered before the scripts load). Chrome runs offline: the page answers the lyrics requests with a fake `Lyric.lyrics.fetch` (a small fake lrclib.net with invented songs and invented lines), so nothing reaches lrclib.net. It uses Chrome's virtual time and the wallpaper's deterministic `Lyric.debug.manual(true)` + `Lyric.debug.step()` (each step moves the song clock too). The page prints `PASS`/`FAIL` lines, `INFO` notes, an `ERRORS: …` line with uncaught errors and `DONE` at the end.

What it covers:

- **Start:** the mode (browser or Wallpaper Engine), the WebGL2 shaders, the Wallpaper Engine listeners, the idle Windows 11 style with its page background and a light menu panel; the frame loop (dozing while nothing moves), Wallpaper Engine's pause and resume (a new size is drawn at once while paused); in Wallpaper Engine mode, a song reported before `main.js` ran (its lookup and its position).
- **Lyrics engine:** LRC parsing (stamps, tags, offset, several stamps per line, empty lines, word stamps), `lineAt`, title cleanup (version tails, video tags, credits, YouTube channels), the song clock (counting without reports, seeks, blending a close report without going backwards, pause), the timing check by ear (`vocalsync.js`, on an invented voice with drum hits in the middle and a guitar on one side: lines stamped 0.5 s early or 0.4 s late are moved by that much, gradually; 0.1 s is left alone; lines that do not follow the voice are not moved; the shift is remembered for the next time), the lookup (search after `/get`, the cache, a refused header retried without it, `429` with `Retry-After`, not found remembered, server errors not remembered).
- **Settings:** themes and "Custom", export/import codes (never with the image path), invalid codes, plain JSON, `sanitize`, localStorage; in Wallpaper Engine mode the theme, code and panel layers.
- **My image:** the file property becomes the `#ls-image` background (a Windows path as a `file:///` URL), the canvas lets it through; a picture that does not load, or none, falls back to the Windows 11 style; the page background and the menu panel follow each look.
- **Rendering on demand:** nothing drawn while idle without motion, idle motion at most 30 frames a second, a show that reacts to the sound every frame, a silent show at most 30 frames a second.
- **Idle ↔ show:** each trigger (automatic with and without media integration, media only, sound only, always, never), the transition time, the pause/stop/silence before turning back (and playing again within it), short sounds that must not start it, "React to audio" off.
- **The lyrics of each song:** looked up on every new song with the reported duration, the song card, the current line (and the ones around it) following the timeline, seeks, the timing adjustment (both ways), pausing; a long line at size 2 in two rows at most; a pause that runs on across an empty LRC line; quick skips (only the last song looked up); the cache; many songs and seeks without the stage growing; right-to-left lines (invented Arabic and Hebrew); lyrics off and "never" (no lookups); not found, plain, instrumental, service errors (asked once more later) and offline; a player without a timeline (counted from the start of the song, with its message) until a report arrives; the timing check on a whole invented song whose lines are stamped half a second early (nothing moves at first, then the lyrics come 0.5 s later; turned off, they follow the stamps); the media integration turned off (its last song is no longer shown).
- **Album colors:** the show and the lyrics accent take the cover colors, the cover reaches the background, white and custom text colors, grey covers, no cover ("Color when there is no album cover"), the menu panel in the album colors during the show and light again after.
- **Kinetic style:** the layer replaces the classic box, lines follow each other, every way in and every camera runs, back to classic. Words that act out what they mean (`js/kinwords.js`): found in the ten languages and not on common words that mean something else, the phrases (turn → transform, fall apart, black and white, to the right, slow motion, turn around) and title words, black in every language (preto, negro…), the picture words and phrases in many languages (sky with `img/sky.jpg` in its letters, no canvas), every one of the 20 pictures painting, the song's pictures painted ahead of time (`prepare`, in a worker: the check waits in real time, since the worker does not follow virtual time), "turn to stone" showing the new word in stone, a falling word already in its first pose, half and the red X, rain and snow over the screen, a lightning flash of at most 30% and never twice within 10 s, the whole-screen effects off, and the word effects off.
- **Languages:** Portuguese (menu, stage message), Arabic right to left (menu, stage message), automatic from Wallpaper Engine, back to English.
- **Also:** render resolution, the FPS limit, every theme, background and animation, the console demo (`Lyric.debug.demo()`: the show, its first line, seek, pause, stop, word stamps without a timeline), the Canvas 2D fallback when the WebGL context is lost for good, and no JavaScript errors.
