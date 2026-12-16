# Hub Creator

Give this file to an AI assistant (ChatGPT, Claude, Gemini or another one) and it can build DashHub pages around how you use your PC. Send it with a message like this one:

> Read this file. From what you know about me, build me a DashHub profile that fits how I use my PC. Ask me a few questions first if you need to.

The assistant writes a profile file. Import it in **Editor → Profiles → Import**. It shows up as a new profile next to yours and replaces nothing. Actions that run commands, open apps or call the network arrive switched off, and you turn each one on yourself once you've checked it.

If the assistant can run commands on your PC (Claude Code, Codex and the like), it can read which extensions you have turned on and import the profile for you.

Everything below is written for the assistant.

---

## For the AI assistant

Your job: produce one DashHub profile file (JSON) that fits this user, then get it imported. Follow these steps in order.

### 1. Learn about the user

Use what you already know about them: their job, the apps they use, games, music, streaming, smart home, AI coding agents. If you know almost nothing, ask at most three short questions, for example:

- What do you do most on your PC (work, games, streaming, music, code)?
- Which apps do you open every day?
- What screen will show DashHub (a Nest Hub, a tablet, a phone)?

Then plan two to five pages around their day, for example a home page, a work page and a stream or game page. Every widget should earn its place: a small screen with fewer, larger items beats a crowded one.

### 2. Find out what this DashHub offers

**If you can run commands on the user's PC**, read the live catalog instead of trusting the lists below:

1. Read the port from `settings.json` in the data folder:
   - Windows: `%APPDATA%\com.dashhub.desktop\settings.json`
   - Linux: `~/.local/share/com.dashhub.desktop/settings.json`
   - macOS: `~/Library/Application Support/com.dashhub.desktop/settings.json`
2. `GET http://127.0.0.1:<port>/api/manifest`. Each entry in `plugins` has `enabled`, and for enabled extensions its `widgets`, `actions` and `controls`, each with its `fields`. Use only those.
3. `GET http://127.0.0.1:<port>/api/admin/export` returns the user's current pages as a profile file. Read it to see what they already have, and reuse the exact values it holds (scene names, Discord channels, Home Assistant entities, app paths).

**If you can't**, use the catalog in section 5 and tell the user which extensions the profile needs. They turn them on in **Editor → Extensions**.

### 3. Write the file

```json
{
  "format": "dashhub.profile",
  "version": 1,
  "profile": { "name": "Evening", "icon": "moon", "apps": [], "trigger": "manual" },
  "pages": [
    { "id": "home", "name": "Home", "icon": "home", "cols": 8, "rows": 5, "widgets": [] }
  ],
  "sequences": []
}
```

- `profile.trigger`: `manual` (the user picks it on the screen), `foreground` (shown while one of `apps` is in front), `fullscreen` (that app is in front and fullscreen) or `launch` (switches when one of `apps` starts). `apps` are process names such as `obs64.exe`, `code.exe`, `steam.exe`, `spotify`.
- At most 30 pages and 400 widgets in one file.
- Ids can be any short text. Import gives every page, widget and sequence a new id, so only `flow.call` → sequence ids need to match inside the file.
- `flow.page` with a page id won't survive import. Use `"page": "next"` or `"page": "prev"`.

### 4. The grid

A page is a grid of **16 columns by 10 rows** of half cells (`cols: 8, rows: 5` counts whole buttons). Every widget has a position and a size in half cells:

```json
{ "id": "w1", "type": "clock", "x": 0, "y": 0, "w": 6, "h": 4 }
```

- `x` goes from 0 to 15, `y` from 0 to 9. `x + w` must stay at or below 16, and `y + h` at or below 10.
- A normal button is `w: 2, h: 2`, so a full page holds 8 × 5 of them.
- Widgets must not overlap. Fill the page without holes: a gap looks like a mistake on the screen.
- The sizes in the catalog are the defaults. Most widgets look better larger (a player at 8 × 4 or 10 × 4, a clock at 6 × 4).

A layout that works on a Nest Hub (1024 × 600):

```
x: 0           6                16
y:0 [ clock 6×4 ][ media.player 10×4  ]
y:4 [ weather 6×2][ btn ][ btn ][ btn ][ btn ][ btn ]
y:6 [ rings 5×4 ][slider 2×4][ btn 4×2 ][ btn 2×2 ][ btn 3×2 ]
y:8 [           ][          ][ btn 4×2 ][ btn 2×2 ][ btn 3×2 ]
```

### 5. Widget catalog

**Core widgets** (always there):

| type | default size | main fields |
|---|---|---|
| `button` | 2 × 2 | `label`, `icon`, `iconOn`, `iconSize` (s, m, l, fill), `bg`, `bgOn`, `actions`, `holdActions`, `doubleActions`, `rules`, `cycle` |
| `slider` | 2 × 6 | `control` (see controls below), `label`, `icon`, `design` (fill, glass, rail, seg), `direction` (auto, v, h), `showValue` |
| `clock` | 4 × 2 | `design` (digital, analog, hour, words, binary), `zone` (an IANA time zone such as `Asia/Tokyo`, empty for local time), `label`, `seconds`, `date`, `hours` (24, 12) |
| `worldclock` | 4 × 4 | `zones` (a list of IANA time zones), `hours` (24, 12) |
| `timer` | 4 × 2 | `label`, `mode` (down, up), `minutes` |
| `value` | 2 × 2 | `label`, `icon`, `text` (with variables, `{system.cpu} %`), `fit` |
| `gauge` | 4 × 2 | `label`, `path`, `max`, `unit`, `alert` |
| `graph` | 4 × 2 | `label`, `path`, `max`, `unit` |
| `rings` | 4 × 2 | `metrics` (list of cpu, ram, gpu, vram, disk, net, swap), `design` (ring, card) |
| `text` | 4 × 2 | `text`, `size` (s, m, l), `align` (left, center) |
| `web` | 6 × 4 | `url`, `zoom`, `reload` (minutes), `interactive` |

Every widget also takes `bg` (a background color such as `#1c3f6e`), `textSize` (s, m, l, xl) and `showWhen` (a condition, see section 7).

**Extension widgets** (only when the extension is on):

| type | size | needs | fields |
|---|---|---|---|
| `system.stats` | 4 × 2 | built in | `metrics` |
| `media.player` | 8 × 4 | media | `design` (ambient, vinyl, classic, cover, minimal, bar, art), `seek`, `immersive`, `expand`, `sheet` (the full-screen layout: side, large, lyrics, focus), `style` (fill, glow, karaoke, pop) |
| `media.lyrics` | 6 × 4 | media | `style` |
| `spotify.player` | 8 × 4 | spotify | same as `media.player` |
| `weather.now` | 4 × 2 | weather | `expand` |
| `battery.list` | 4 × 4 | battery | |
| `notifications.list` | 6 × 4 | notifications | |
| `agents.sessions` | 6 × 4 | agents | `only` (all, claude, codex, copilot, gemini, cursor, muse, antigravity, opencode, amp, hermes), `expand` |
| `agents.usage` | 4 × 4 | agents | |
| `discord.voice` | 6 × 6 | discord | `compact` |
| `habits.calendar` | 11 × 6 | habits | |
| `habits.today` | 5 × 6 | habits | |
| `habits.habit` | 4 × 4 | habits | `habit` (the habit's name in lower case), `icon` |
| `discord.channel` | 6 × 6 | discord | `guild`, `channels`, `rotate`, `every`, `media` |
| `network.monitor` | 4 × 4 | network | |
| `obs.scenes`, `obs.status` | 8 × 4, 6 × 4 | obs | |
| `obs.mixer`, `obs.monitor`, `obs.events` | 8 × 6, 8 × 6, 6 × 6 | obs | `inputs`, `view` (program, preview, source) |
| `streamlabs.scenes`, `streamlabs.status`, `streamlabs.mixer`, `streamlabs.events` | 8 × 4, 6 × 4, 8 × 6, 6 × 6 | streamlabs | |
| `twitch.events`, `twitch.chat` | 6 × 4, 6 × 6 | twitch | |
| `homeassistant.entity` | 2 × 2 | homeassistant | `entity`, `name`, `icon`, `tap` (auto, toggle, sheet, none) |
| `homeassistant.player`, `.thermostat`, `.camera`, `.room`, `.todo`, `.activity` | 8 × 4, 4 × 2, 4 × 4, 4 × 4, 4 × 4, 4 × 4 | homeassistant | `entity` or `area` |

### 6. Action catalog

A button runs a list of actions: `{ "do": "<extension>.<action>", ...fields }`.

**Flow** (built in): `flow.call` (`sequence`), `flow.delay` (`ms`, up to 10000), `flow.if` (`branches`, `else`), `flow.page` (`page`: next, prev), `flow.repeat` (`times`, `actions`), `flow.set` (`name`, `op`: set, toggle, add, `value`).

**Computer** (built in, also on Linux under the same `windows.` prefix):
`windows.app` (`path`, `process`, `mode`: toggle, open, close), `windows.open` (`target`: a file, folder or website), `windows.command` (`cmd`), `windows.mute`, `windows.mic_mute`, `windows.volume_step` (`step`), `windows.lock`, `windows.sleep`, `windows.screen_off`, `windows.power` (`what`: shutdown, restart, hibernate, signout), `windows.screenshot`, `windows.desktop`, `windows.explorer`, `windows.task_manager`, `windows.close_window`, `windows.recycle`, `windows.settings` (`page`: sound, display, bluetooth, network, windowsupdate, apps-volume, nightlight, notifications, gaming-gamebar).

**Keyboard and mouse** (built in): `keyboard.hotkey` (`keys`, for example `"ctrl+shift+m"`), `keyboard.text` (`text`), `mouse.click` (`button`, `double`), `mouse.move` (`x`, `y`, `relative`), `mouse.scroll` (`notches`).

**Media:** `media.toggle`, `media.next`, `media.prev`, `media.seek` (`pos`).

**Discord:** `discord.mute`, `discord.deafen`, `discord.leave`, `discord.ptt`, `discord.join` (`guild`, `channel`).

**Spotify:** `spotify.toggle`, `spotify.next`, `spotify.prev`, `spotify.like`, `spotify.shuffle`, `spotify.repeat`, `spotify.playlist` (`playlist`), `spotify.add` (`playlist`), `spotify.device` (`device`), `spotify.seek` (`pos`).

**SteelSeries Sonar:** `sonar.mute` (`channel`: master, game, chatRender, chatCapture, media, aux, `mix`: monitoring, streaming, both, `op`: toggle, on, off), `sonar.set_volume` (`channel`, `mix`, `value`, `relative`).

**OBS Studio:** `obs.scene` (`scene`), `obs.stream`, `obs.record`, `obs.replay` (`mode`: toggle, start, stop), `obs.save_replay`, `obs.pause`, `obs.mic`, `obs.mute` (`input`), `obs.source` (`scene`, `source`, `mode`), `obs.filter` (`source`, `filter`, `mode`), `obs.virtualcam`, `obs.studio`, `obs.transition`, `obs.previous_scene`, `obs.chapter` (`name`), `obs.screenshot`, `obs.text` (`input`, `text`), `obs.set_volume` (`input`, `level`), and more in the manifest.

**Streamlabs Desktop:** the same set with the `streamlabs.` prefix (`scene`, `stream`, `record`, `replay`, `mic`, `mute`, `source`, ...).

**Twitch:** `twitch.marker`, `twitch.clip`, `twitch.chat` (`text`), `twitch.announce` (`text`, `color`), `twitch.title` (`title`), `twitch.category` (`search`), `twitch.raid` (`channel`), `twitch.shoutout` (`channel`), `twitch.ad` (`length`), `twitch.poll` (`title`, `choices`, `duration`), `twitch.chat_mode` (`mode`: slow, emote_only, followers_only, subscribers_only), `twitch.shield`.

**YouTube:** `youtube.chat` (`text`).

**Home Assistant:** `homeassistant.light` (`light`, `mode`), `homeassistant.entity` (`entity`, `mode`), `homeassistant.scene` (`scene`), `homeassistant.script` (`script`), `homeassistant.area` (`area`, `what`, `mode`), `homeassistant.color`, `homeassistant.temperature`, `homeassistant.todo_add`, `homeassistant.speak`, `homeassistant.notify`, `homeassistant.service`.

**Hue and Elgato lights:** `hue.light` (`light`, `mode`), `hue.scene` (`scene`), `hue.set_brightness`, `hue.color`, `hue.white`, `elgato.light` (`light`, `mode`), `elgato.color`, `elgato.temperature`.

**Other:** `http.request` (`method`, `url`, `headers`, `body`, `name`, `path`), `http.get_json`, `clipboard.copy` (`text`), `clipboard.read` (`name`), `clipboard.clear`, `network.wake` (`device`), `habits.tick` (`habit`).

**Controls** for a `slider`'s `control` field: `windows.volume`, `discord.input`, `discord.output`, `spotify.volume`, `sonar.volume` (with `channel` and `mix` on the slider), `obs.volume` and `streamlabs.volume` (with `input`), `hue.brightness` and `elgato.brightness` (with `light`), `homeassistant.brightness` (with `light`), `homeassistant.level` (with `entity`).

**Values from the user's own setup.** Fields such as an OBS `scene`, a Discord `channel`, a Home Assistant `entity`, a Spotify `playlist` or an app `path` must match what exists on their PC. Use a value only when you know it exactly (from the export in step 2 or from the user). Otherwise leave the field out and tell the user to pick it in the editor: a wrong value fails, an empty one is easy to fill.

### 7. States, conditions and sequences

A button lights up from the live state with `rules`. The first state whose conditions are true is shown:

```json
{
  "type": "button", "x": 0, "y": 6, "w": 2, "h": 2,
  "label": "Mic", "icon": "mic",
  "actions": [{ "do": "discord.mute" }],
  "rules": [{ "name": "Muted", "conds": [{ "path": "discord.mute", "op": "true" }], "icon": "mic-off", "label": "Muted", "active": true }]
}
```

Operators: `true`, `false`, `==`, `!=`, `>`, `<`, `>=`, `<=`, `contains`. Useful state paths: `system.cpu`, `system.ram`, `system.focus` (the app in front), `media.playing`, `windows.muted`, `windows.mic_muted`, `discord.mute`, `discord.deaf`, `discord.channel` (true during a call), `obs.streaming`, `obs.recording`, `spotify.playing`, `vars.<name>` for variables set with `flow.set`. With command access, `GET /api/events` streams the whole state.

`showWhen` hides a widget while its condition is false, and a neighbour of the same height or width takes its space: `"showWhen": { "path": "discord.channel", "op": "true" }`.

A sequence is a named action list several buttons can call:

```json
"sequences": [{ "id": "golive", "name": "Go live", "actions": [{ "do": "obs.scene", "scene": "Starting" }, { "do": "flow.delay", "ms": 5000 }, { "do": "obs.stream", "mode": "start" }] }]
```

A button calls it with `{ "do": "flow.call", "sequence": "golive" }`. The full rules for branches, gestures and variables are in [docs/LOGIC.md](docs/LOGIC.md).

### 8. Icons

Use one of these names for `icon`, `iconOn`, a page or a profile:

`home grid mic mic-wave mic-off headphones headphones-off volume volume-off play pause next prev music gamepad chat discord phone-off lock sliders plug bell clock cpu monitor memory disk app folder terminal keyboard mouse globe moon sun cloud cloud-sun rain snow fog bolt drop branch grip repeat variable note layers type puzzle star heart power camera video record broadcast user bot battery settings alert image plus minus x check trash copy chevron-up chevron-down chevron-left chevron-right bluetooth battery-charging battery-low download upload shuffle wifi speed lightbulb thermometer lock-open door shield tv speaker fire leaf gift user-add coin megaphone trophy flag eye eye-off scissors film timer pulse refresh swap stop group send list map-pin rocket chart cart key window sparkle search webcam screenshot bookmark windy snowflake garage sofa water siren walk steam spotify twitch youtube`

### 9. Check, then import

Before you hand the file over, check that:

- it is valid JSON with `"format": "dashhub.profile"` and `"version": 1`
- no two widgets on a page overlap and none goes past 16 × 10
- every `type`, `do` and `control` comes from the catalog or the manifest
- every `flow.call` points to a sequence in the file
- labels are short (one or two words fit on a button)

**Without command access**, give the user the file (`my-hub.json`) and these steps: open DashHub, go to **Editor → Profiles → Import**, pick the file, read the summary, confirm. Then list the extensions they need to turn on and the fields they need to fill in the editor.

**With command access**, save the file, then preview it and import it:

```
POST http://127.0.0.1:<port>/api/admin/import/preview   (body: the file)
POST http://127.0.0.1:<port>/api/admin/import           (body: the file)
```

The preview lists the pages, the missing extensions and the actions that will arrive switched off. Show that summary to the user and import only after they agree. Never write `deck.json` yourself: the import keeps their current setup safe, and a direct edit doesn't.

After the import, tell the user to open the new profile in the editor and turn on, one by one, the actions marked for review (commands, apps, typing, HTTP, Home Assistant). DashHub leaves them off on purpose.

### 10. A full example

A home page for someone who listens to music, talks on Discord and codes:

```json
{
  "format": "dashhub.profile",
  "version": 1,
  "profile": { "name": "My day", "icon": "sun", "apps": [], "trigger": "manual" },
  "pages": [
    {
      "id": "home", "name": "Home", "icon": "home", "cols": 8, "rows": 5,
      "widgets": [
        { "id": "clock", "type": "clock", "x": 0, "y": 0, "w": 6, "h": 4 },
        { "id": "player", "type": "media.player", "x": 6, "y": 0, "w": 10, "h": 4, "design": "ambient" },
        { "id": "weather", "type": "weather.now", "x": 0, "y": 4, "w": 6, "h": 2 },
        { "id": "prev", "type": "button", "x": 6, "y": 4, "w": 2, "h": 2, "label": "Back", "icon": "prev", "actions": [{ "do": "media.prev" }] },
        { "id": "play", "type": "button", "x": 8, "y": 4, "w": 2, "h": 2, "label": "Play", "icon": "play", "actions": [{ "do": "media.toggle" }],
          "rules": [{ "name": "Playing", "conds": [{ "path": "media.playing", "op": "true" }], "icon": "pause", "label": "Pause" }] },
        { "id": "next", "type": "button", "x": 10, "y": 4, "w": 2, "h": 2, "label": "Next", "icon": "next", "actions": [{ "do": "media.next" }] },
        { "id": "lock", "type": "button", "x": 12, "y": 4, "w": 2, "h": 2, "label": "Lock", "icon": "lock", "actions": [{ "do": "windows.lock" }] },
        { "id": "shot", "type": "button", "x": 14, "y": 4, "w": 2, "h": 2, "label": "Capture", "icon": "screenshot", "actions": [{ "do": "windows.screenshot" }] },
        { "id": "rings", "type": "rings", "x": 0, "y": 6, "w": 6, "h": 4, "metrics": ["cpu", "ram", "gpu"], "design": "card" },
        { "id": "vol", "type": "slider", "x": 6, "y": 6, "w": 2, "h": 4, "control": "windows.volume", "label": "PC", "icon": "volume", "design": "rail", "direction": "v" },
        { "id": "mic", "type": "button", "x": 8, "y": 6, "w": 4, "h": 2, "label": "Mic", "icon": "mic", "actions": [{ "do": "discord.mute" }],
          "rules": [{ "name": "Muted", "conds": [{ "path": "discord.mute", "op": "true" }], "icon": "mic-off", "label": "Muted", "active": true }] },
        { "id": "deaf", "type": "button", "x": 8, "y": 8, "w": 4, "h": 2, "label": "Headset", "icon": "headphones", "actions": [{ "do": "discord.deafen" }],
          "rules": [{ "name": "Deafened", "conds": [{ "path": "discord.deaf", "op": "true" }], "icon": "headphones-off", "active": true }] },
        { "id": "code", "type": "button", "x": 12, "y": 6, "w": 4, "h": 2, "label": "Focus", "icon": "terminal", "actions": [{ "do": "flow.call", "sequence": "focus" }] },
        { "id": "page", "type": "button", "x": 12, "y": 8, "w": 4, "h": 2, "label": "Work", "icon": "chevron-right", "actions": [{ "do": "flow.page", "page": "next" }] }
      ]
    },
    {
      "id": "work", "name": "Work", "icon": "terminal", "cols": 8, "rows": 5,
      "widgets": [
        { "id": "agents", "type": "agents.sessions", "x": 0, "y": 0, "w": 10, "h": 10 },
        { "id": "usage", "type": "agents.usage", "x": 10, "y": 0, "w": 6, "h": 6 },
        { "id": "notifs", "type": "notifications.list", "x": 10, "y": 6, "w": 6, "h": 4 }
      ]
    }
  ],
  "sequences": [
    { "id": "focus", "name": "Focus mode", "actions": [
      { "do": "media.toggle" },
      { "do": "discord.deafen" },
      { "do": "flow.page", "page": "next" }
    ] }
  ]
}
```
