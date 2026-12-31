# Lyric Stage WSS

The Lyric Stage wallpaper as it comes with Web Screen Share (off by default; pick it in the Settings, `wss:lyric-stage-wss`). It is Lyric Stage with the Kinetic lyrics as its only style, and lyrics that keep clear of the room: see [In the room of Web Screen Share](#in-the-room-of-web-screen-share).

An animated wallpaper for Wallpaper Engine (**Web** type). While no music plays it looks like a plain desktop wallpaper: original artwork in the mood of the Windows 11 and Windows 10 wallpapers, or your own image. When a song starts, it turns into a stage: a background that moves to the music in the colors of the album cover, and the lyrics of the song line by line, in sync. When the music stops, it turns back into the wallpaper.

It also opens directly in a browser (open `index.html`; press **M** for the settings menu), which is handy for trying the looks; the song and its lyrics come from Wallpaper Engine.

## Highlights

- **Before the music:** three original looks (**Windows 11 style**, light and dark: soft blue light and flowing translucent ribbons; **Windows 10 style**: light shafts on deep blue) or **My image**. They are drawn from scratch, with no Microsoft artwork or logos. **Gentle motion while waiting** makes them drift slowly; without it the wallpaper stands still and the graphics card has nothing to draw.
- **The transformation:** by default it happens when a player reports a song through Wallpaper Engine's media integration, or when there has been sound with no song reported for a while (a music bot, a game, a browser tab: **Seconds of sound with no song reported before the show starts**, 10 by default). A show started by sound alone leaves out the player's paused song. It can also be kept always on or never. The wallpaper dissolves into the show along a glowing front (**Transition**), and comes back after the music has been paused for a while (**Back to the wallpaper after a pause of**).
- **The show:** ten backgrounds in the album colors: an aurora, a deep space nebula, liquid colors (the cover's colors swirling), the blurred album cover, concert spotlights, a laser show, a tunnel of light, a retro synthwave sunset, a night city whose windows light up with the spectrum, or a dark and minimal look (**Background**, **Background speed**), with optional floating particles. The song title and artist (with the cover) open the song big in the middle, then move to a corner.
- **Reacting to the music:** every background reacts its own way to the bass, the mids, the beats (**Flashes on the beat**), the treble hits (**Sparkles with the treble**), the drops, when the bass slams back after a build-up (**Big moment on the drop**), and moves faster while the music is intense (**Moves faster when the music is intense**); all of it scaled by **Reaction strength**, with no hard strobes.
- **Kinetic lyrics:** every line becomes a typographic poster. Its words take mixed typefaces, sizes, angles and outlines in one of about forty compositions, come in with one of twenty-two moves, light up as they are sung and leave when the next line comes; words that come back travel to their new place. Each part of the song (verse, pre-chorus, chorus, bridge) has its own layouts, moves and light, and the camera follows the words, runs along the lyrics or punches on the beat. Options: how the lines come in, unusual layouts, camera, reaction, flashes, the light behind the words and the song title passing in the background. Right-to-left lyrics (Arabic, Hebrew) read the right way; songs with no timing scroll along approximately and an instrumental song shows "♪ ♪ ♪". This style is the engine of [Kinetic Lyrics](#credits), used and adapted with its creator's permission.
- **Words that act out what they mean** (**Words act out what they mean**), recognized in English, Portuguese, Spanish, French, Italian, German, Russian, Japanese, Korean and Chinese:
  - **Motion:** falling words drop, rising ones float up, "spin" and "world" spin, "boom" explodes, whispers shrink, held notes swell; jump bounces, dance makes the letters bob, run shoots in with speed lines, drunk sways, wind blows the word sideways, the letters of "wave" ride a wave, fly arcs in, "upside down" turns over, "backwards" shows mirrored, "left" and "to the right" slide that way, open spreads the letters and close squeezes them, together and apart bring them in or out, clock ticks, breathe swells slowly, scream grows and trembles, eye blinks.
  - **Looks:** fire flickers, ice freezes with a crack, snow is icy, the moon glows silver, light and sun shine (the sun warm), dark is a black word with a light outline, rainbow runs through its colors, neon flickers on, shadow casts a long shadow, color names take their color, a kiss turns pink with a heart, tears roll down, dream floats out of a blur, stop turns red and freezes the camera a moment, and words of the song's title take the accent color.
  - **Pictures in the letters:** twenty kinds of word show a picture inside their letters: **sky**, **space** (a nebula with stars), **fire**, **ocean**, **lava**, **gold**, **stone**, **ice**, **forest**, **flowers**, **sunset** (also "pôr do sol", "golden hour"), **storm**, **city** (buildings with lit windows; also "street", "rua", "city lights"), **aurora** (also "northern lights"), **desert**, **glitter**, **metal**, **matrix** (code, digital), **blood** and **cloud**. The picture is the word's own background, so it moves with the word, from a different spot of the picture each time. Some keep a little extra: gold and metal get a shine sweeping across, fire flickers, ice cracks, the ocean bobs, stone lands heavily, a storm draws a bolt and rain, glitter sparkles, matrix flickers on, blood drips, a cloud floats, a sunset warms the screen.
  - **Your own pictures:** the pictures are painted by the wallpaper (no image files needed), in the background when the song's lyrics arrive, so painting them never holds up the animation. To use a photo instead, put it in the wallpaper's `img/` folder named after the kind, as `.jpg`, `.png` or `.webp`: `sky`, `space`, `fire`, `ocean`, `lava`, `gold`, `stone`, `ice`, `forest`, `flowers`, `sunset`, `storm`, `city`, `aurora`, `desert`, `glitter`, `metal`, `matrix`, `blood`, `cloud` (for example `img/lava.jpg`). A landscape picture about 2000 px wide works best; keep it light (under about 600 KB). `img/sky.jpg` is already there.
  - **Cut, mark, repeat:** **half** loses its bottom half, **door** opens like a double door with light pouring out, **switch** slides its halves past each other, **wrong** gets a red X and **yes** a green ✓, break cracks, cut is slashed in two, glitch splits into red and cyan, cage drops bars over the word, secret shows under a black bar that slides off when it is sung, echo and "over and over" leave fading copies, forever sends copies into the distance, again stutters, a mirror shows a reflection, rain drips, stars sparkle, music lets notes rise, lightning draws a bolt.
  - **Phrases:** "turn to stone" / "virou pedra" makes the turning word become the other one (in its material when it has a picture: stone, gold, ice…), "fall apart" / "desmoronar" scatters the letters, "light up" lights the word and the light behind it, "black and white" turns the line gray, "slow motion" slows it, "turn around" / "dá a volta" flips it around.
  - **Over the whole screen** (**Effects over the whole screen**): rain and snow fall over everything, night dims the screen, the sun warms it, and lightning flashes it softly (never above 30%, short, at most once every 10 seconds, and only with **Impact flashes** on).
- **Themes:** Album Stage (default), Neon Concert, Minimal, Cinema, Poster, Retro Wave and Kinetic.

## What it needs

- **Audio visualizer:** the spectrum in the album colors, in nine styles: bars, a wave, mirrored bars with a reflection, an LED equalizer with falling peaks and silk waves along the bottom; a ring, spikes or pulse rings around the center (the song card fits inside); bars along the screen edges (**Audio visualizer**, **Visualizer size**), drawn in the same pass as the background.
- **Smart visualizer:** with no line to sing (instrumental parts, before the first line, no lyrics, a show of sound alone) the visualizer grows and takes the stage.
- **Song card:** a progress bar with the time in the corner card, and the cover as a square or as a spinning vinyl record that stops when the song is paused.
- **Transitions:** the wallpaper turns into the show (and back) as burning paper, ripples, pixels, shattered glass, a sweep of light, a vortex or a glitch, or a different one each time (**Transition effect**).
- **Several monitors:** spanned across 2–4 screens (**Monitors**), the lyrics take one screen (**Screen with the lyrics**) and the others show a big "now playing" panel with the cover (the vinyl turns there too), title, artist and progress; the transitions and the round visualizers start from the lyrics screen.
- **Media integration:** turn on **Media integration** in the Wallpaper Engine settings. That is how the wallpaper learns which song is playing (title, artist, album, cover) in Spotify, browsers and any player that shows up in the Windows media overlay. Without it the show still starts on sound, but there is no song title, no album colors and no lyrics.
- **Song position:** players that report their position (Wallpaper Engine's media timeline) get lyrics synced to the second, seeks included. With players that don't, the timing is counted from the start of the song; **Timing adjustment** (Lyrics) moves the lyrics earlier or later.
- **Timing fixed by ear (experimental):** LRCLIB's synced lyrics are timed by volunteers, and some come early or late by the same amount all through the song (timed for another version, or just off). With **Fix the timing by listening to the singing** (Lyrics, on by default, needs "React to audio"), the wallpaper listens for where the voice comes in (the middle of the stereo image, in the voice's range, drum hits left out) and compares it with each line's stamp; once at least 8 lines, and a third of the lines heard, agree on the same shift, and two different readings of it match, the lyrics slide by it (0.2–1.2 s, earlier or later; smaller differences are left alone). Lyrics that do not follow the voice (another song's) are not moved. The shift found is remembered for those lyrics (only their LRCLIB id and the shift, in the browser storage), so they start in place the next time. It needs a player that reports its position. **Timing adjustment** still applies on top.
- **Internet access** for the lyrics.

## Lyrics (LRCLIB)

The lyrics are looked up while the song plays on [LRCLIB](https://lrclib.net), a free, open database of synced lyrics (no account or key). Only the song title, artist and duration are sent. Synced lyrics are preferred; when a song only has plain lyrics, they scroll along with the song approximately; when there are none, the wallpaper says so and keeps the show going.

The wallpaper itself contains **no lyrics**: they are fetched at runtime, kept in memory while the wallpaper runs (a small cache of recent songs, so skipping back does not ask again) and never written to disk or browser storage.

## My image

Pick **My image** under **Wallpaper** (Before the music) and choose a picture in the **Image** field of the Wallpaper Engine panel. To keep the real Windows wallpaper until the music starts, choose `C:\Windows\Web\Wallpaper\Windows\img0.jpg` (on Windows 11, `img19.jpg` in the same folder is the dark version). The picture covers the screen, centered. The image field only exists in the Wallpaper Engine panel: in a browser, My image shows the Windows 11 style instead.

## In the room of Web Screen Share

In the app the wallpaper gets the room's layout (`window.wssRegisterLayoutListener`): the free area (the streams' area, without the room's top and without the people bar and the chat when they are pinned) and what covers the wallpaper inside it (the streams, the "nobody is streaming" text, the "now playing" band). `js/room.js` finds the empty rectangles left around them, and:

- each line is composed for an empty space, smaller when the space is small; with two good spaces (the two sides of a stream) the lines take turns in them. A narrow or low space still gets the line, shrunk to fit, and each space's edges fade out softly;
- when the room changes during a line (a stream starts or ends, a bar is pinned, the window is resized), the line glides into the free space; a line that would get too small there comes in again, composed for its new place;
- the song card, the messages and the lyrics without timing go to the biggest empty space; the small song card goes to the bottom left corner of the free area when nothing covers it there;
- with no space big enough left, the lyrics stay hidden until there is one.

Outside the app nothing of this arrives, and the wallpaper takes the whole screen as Lyric Stage does.

In the app, the song and its timing come from the music bot when you are in the voice channel, and the sound from the app.

## Installing in Wallpaper Engine

1. Copy this folder to `...\steamapps\common\wallpaper_engine\projects\myprojects\lyric-stage-wss\`.
2. The wallpaper shows up as **Lyric Stage WSS** under "My Wallpapers" (`preview.gif`, an animated demo with invented lines, is its thumbnail).
3. Turn on **Media integration** in the Wallpaper Engine settings, if it is not on yet.

## Languages

31 languages: Arabic (right-to-left), Belarusian, Bulgarian, Catalan, Chinese (Simplified and Traditional), Croatian, Czech, Dutch, English, French, German, Greek, Hungarian, Indonesian, Italian, Japanese, Korean, Norwegian, Polish, Portuguese (Brazil and Portugal), Romanian, Russian, Slovak, Slovenian, Spanish, Swedish, Turkish, Ukrainian and Vietnamese. English is the default. The lyrics always show as the song has them.

- **Wallpaper Engine panel:** localized through the `localization` block in `project.json`. Wallpaper Engine picks the language of its own UI and falls back to English (it has no Catalan or Croatian UI).
- **Hidden menu and messages:** follow the **Language** setting. Automatic uses the language Wallpaper Engine reports, then the browser's, and falls back to English.

English lives in the code (option labels in `js/settings.js`, UI strings in `js/i18n.js`). Each other language is `js/lang/<code>.js`, keyed by where the text appears (`s.<option>`, `o.<option>.<choice>`, `g.<group>`, `n.<group>`, `menu.title`, `lyrics.searching`…); `pt-pt` only holds what differs from `pt`. After adding or changing a text, translate it in every file and run `node desktop/test/lyric-stage-wss/i18n-check.js` from the repository root.

## Structure

| File | Purpose |
|---|---|
| `index.html` | Wallpaper Engine / browser page: the image layer, the background canvas and the stage |
| `css/lyric.css` | Page layers, settings menu and toasts; every id and class is prefixed `ls-` |
| `css/stage.css` | The lyrics and the song card |
| `js/settings.js` | **Single source of truth** for settings and themes |
| `js/i18n.js` | UI strings and language detection |
| `js/main.js` | Core: settings, idle ↔ show, album colors, lyrics on each new song, render loop |
| `js/media.js` | The song playing (Wallpaper Engine media integration): title, artist, cover, album colors, timeline |
| `js/songclock.js` | Where we are in the song, smooth between the player's position reports |
| `js/lyrics.js` | Lyrics lookup on LRCLIB (cache, retries, title cleanup) and LRC parsing |
| `js/vocalsync.js` | The lyrics' timing checked against the singing (how late or early each song's lines come) |
| `js/gfx.js` | WebGL2 background (the idle looks, the show, the transition), with a Canvas 2D fallback |
| `js/stage.js` | The lyrics layer, the song card and the messages (DOM) |
| `js/room.js` | The room of Web Screen Share: the empty spaces left for the lyrics |
| `js/kinetic.js`, `css/kinetic.css` | The Kinetic lyrics (the Kinetic Lyrics engine, adapted) |
| `js/kinwords.js` | The Kinetic style's words that act out what they mean (word lists in ten languages, the effects, the painted pictures in the letters and the photos that replace them, the whole-screen effects) |
| `img/sky.jpg` | The sky seen in the letters of the word "sky" in the Kinetic style (any other picture kind can get a photo here too, see the word effects above) |
| `js/audio.js` | Wallpaper Engine audio and browser capture (microphone/tab); beats; each channel's levels for the timing check |
| `js/menu.js` | Hidden menu (M key) |
| `js/util.js` | Math, color and file path helpers |
| `js/lang/<code>.js` | Translations, one file per language (English is in the code) |

## Performance

- The background is a single full-screen shader pass. While waiting for music without motion, nothing is drawn at all until something changes, and the frame loop dozes (about ten quick checks a second instead of a frame every refresh).
- **Render resolution** (General) draws the background at 75% (default) or 50% for weaker GPUs.
- The lyrics are plain text on top: the page only changes when a word or a line changes.
- Lyrics are fetched once per song (and cached), never per frame.
- **Gentle motion while waiting** draws at most 30 frames a second (it moves slowly). So does the show while nothing reacts to the music (paused or silent, or **Background reacts to the music** off); the transitions and a show that reacts get every frame.
- When Wallpaper Engine pauses the wallpaper (`wallpaperPropertyListener.setPaused`), rendering stops until it resumes; the lyrics are still in sync afterwards (the song position goes by the real time).
- Without WebGL2 (or when its context is lost for good) the background falls back to a simpler Canvas 2D version.

## Trying things out

The room can be tried with `desktop/test/lyric-stage-wss/room.html` (see the README there). In a browser (or the Wallpaper Engine developer tools), the console has `Lyric.debug` (see `js/main.js`). Its demo plays a made-up song from start to end without a player: it fakes the media events (title, cover, playback, position, a beat) and answers the lyrics lookup itself with invented lines, so it works offline too.

```js
var d = Lyric.debug.demo();   // the show comes in; the song card, then the lyrics
d.seek(40);                    // jump to a later line
d.pause();                     // back to the wallpaper after the pause setting
d.play();
d.stop();                      // the player stops (and the lookup goes back to lrclib.net)
```

| Call | What it does |
|---|---|
| `Lyric.debug.demo(options)` | Plays the demo song and returns `{ pause(), play(), seek(seconds), position(), stop() }`. Options: `title`, `artist`, `album`, `duration` (s), `lrc` (your own **invented** lines, LRC format), `words: true` (a stamp before each word, for **Word by word**), `at` (start position, s), `timeline: false` (a player that does not report the position), `audio: false` (no fake beat), `colors` (three CSS colors for the made-up cover), `cover: false`, `found: false` (no lyrics found) |
| `Lyric.debug.state()` | What shows now: `mode` (`idle`, `in`, `show`, `out`), `show` (0–1), `source` (what keeps the show on: `media`, `sound`, `always`), `idle` (the look in use), `image` (My image: `none`, `loading`, `ok`, `bad`), `lyrics` (the lookup: `searching`, `synced`, `plain`, `instrumental`, `notfound`, `error`), `line` and `text` (the current line), `pos` (the song position the lyrics follow, timing adjustment included), `autoShift` (the shift the timing check applies now, s; > 0: the lyrics come later), `synced` (the player reports the position), `renders` (background frames drawn so far), `loop` and `dozing` (the frame loop runs; it dozes while nothing moves)… |
| `Lyric.debug.manual(true)` | Stops the automatic frames; then `Lyric.debug.step(dt)` draws one frame of `dt` seconds and moves the song clock by as much (deterministic tests and screenshots). `manual(false)` resumes |
| `Lyric.app.setValue(key, value)` | Changes a setting, as the menu does (keys in `js/settings.js`), e.g. `Lyric.app.setValue('trigger', 'always')` |

`Lyric.stage.state()` tells what the stage shows (the big card, the corner card, the lyrics, the message, the room and the cards' space); `Lyric.kinetic.state()` the line on screen.

## Changing settings or themes

Edit `js/settings.js` and regenerate the Wallpaper Engine panel (from the repository root):

```bash
node desktop/test/lyric-stage-wss/build-project.js
```

## How themes work

- **In the browser:** picking a theme copies its values; changing any visual option afterwards switches the theme to "Custom".
- **In Wallpaper Engine:** the theme is the base. Any panel option you change (away from its default) takes priority over it. A code pasted into "Import code" sits in between: it overrides the theme and is overridden by the panel.

## Export and import

In the browser menu, **Export code** produces a `LYRIC1:…` string with everything that differs from the defaults (your own image is not included). It can be imported in another browser (**Import code** button) or pasted into the **Import code** field of the Wallpaper Engine panel.

## Credits

The **Kinetic** lyrics style is the rendering engine of *Kinetic Lyrics*, a Wallpaper Engine wallpaper, used and adapted with its creator's permission (`js/kinetic.js`, `css/kinetic.css`). Lyric Stage keeps its compositions, moves, word effects, sections and camera, and feeds them its own lyrics, song clock, colors and audio.
