# How it works

Plain JavaScript in `extension/`, loaded by Chrome as it is.

## The files

| File | Runs in | Does |
|---|---|---|
| `library.js` | claude.ai, apart from the page's own scripts | The whole library: every screen, saving, the keyboard |
| `widget.js` | same | The small bar above Claude's message box: where it is, when it shows, and its short messages (`PLWidget`). Its buttons open the library. Also `PLDrag`, which drags the bar here and the library in `library.js` |
| `data.js` | same | Profiles, versions, backups, search, and building the finished text (`PLData`). No screens or storage, so Node can test it. The background and the settings page load it too, for backups |
| `variables.js` | same | Reads variables: `{{Name}}`, `{{Name = start}}`, `{{Name: a \| b}}` (`PLVars`) |
| `insert.js` | claude.ai's own page (`world: MAIN`) | Finds Claude's message box and puts text in it. It has to be in the page to reach Claude's editor |
| `background.js` | background | Toolbar button, settings requests, and every request to Claude |
| `claude.js` | background | The only file that talks to Anthropic. Models, errors in plain words, streaming, and the web search that Anthropic runs for a profile. Its `MODELS` is the only list of model names and price marks, and its `LEVELS` the only list of thinking levels |
| `prompter.js` | background | What Claude is told, what may be sent (`readJob`), how long an answer may get at each thinking level (`roomFor`), and the shape of its answers. `TYPES` holds the instructions for each type of new prompt, and `KINDS` those for Make it better. The names on screen are `PROMPT_TYPES` in `data.js` |
| `backup.js` | background and the settings page | Reads and writes the backup file, and keeps Chrome's way into it in its own database (`BackupFile`) |
| `keystore.js` | background | The API key, encrypted in its own database, the chosen model and thinking level, and the person's OK (`TERMS`) |
| `settings.*` | the extension's own page | Adding, testing and removing the key, and picking the model |
| `settings-backup.js` | same | The backup on the settings page: every screen of it, Chrome's file windows and its question |
| `theme.js` | same | Light or dark on the settings page, set before the page is drawn |

## How the parts talk

- **library.js and insert.js:** page events `prompt-library:insert` and `prompt-library:result`, with an id. The answer is `ok`, `no-box` or `failed`. On anything but `ok`, the prompt is copied to the clipboard.
- **insert.js and widget.js:** `prompt-library:find` asks which box is the message box, and insert.js answers at once with `prompt-library:box` on that box. So the bar is always at the box a prompt would go in. `swap: true` in an `insert` event puts the text in place of everything in the box, and `back: true` undoes that. widget.js reads the box right before, in the same go, so nothing typed can get lost in between.
- **library.js and widget.js:** the end of library.js hands widget.js the few things it may know and do, and nothing else. library.js calls `update()` when the library opens or closes, `letGo()` right before it opens, `key()` for keys pressed in the bar, `read()` to see what is in Claude's box, and `replaced()` when a prompt took the place of the message, for Undo.
- **library.js and background.js:** small messages (`open-library`, `loaded`, `ai-ready`, `ai-model`, `ai-level`, `ai-agree`, `open-settings`), and one connection named `ai` for each request to Claude. Closing the connection stops the request. Three at most for each tab. `ai-ready` answers with the picked model, the picked thinking level and the lists to pick from. `ai-model` and `ai-level` switch them. The library waits for that answer before it opens a connection, so a message never goes to the model or level before.
- **Trust:** background.js accepts `ai` connections, `ai-model` and `ai-level` only from claude.ai's top frame, and key requests only from the settings page. `ai-model` takes an id from `MODELS`, `ai-level` one from `LEVELS`, and they change nothing else. Neither is ever read from the request itself. `readJob` lets through only the fields it knows.

## The screens in library.js

`view` is one of `closed`, `home`, `desk`, `business`, `past`, `organize`. `render()` draws the current one from scratch. `keepPlace(render)` does the same without losing the cursor or scroll position.

A **desk** is one open prompt: its text, what was typed in its variables (`values`), the chat about it (`talk`), and its Undo and Redo steps. `desks` holds every prompt opened in this tab, which is why going back and forth loses nothing. The functions to know:

| Function | Answers |
|---|---|
| `dirty(d)` | Does it differ from what was saved? |
| `unfinished(d)` | Should it be listed under "Not finished"? |
| `worth(d)` | Should it survive a refresh? |
| `meetSaved(d)`, `meetNewer(d)` | The saved prompt changed or was deleted elsewhere. What now? |
| `putIn()` | The checks before a prompt goes into the chat |
| `noneYet(d)` | Is there an interview but no prompt yet? |

A desk has the three ways to chat too (`how`), and `pickWay()` starts one. `asker` is the way that asked the last question, `suggest` its suggested answer, and `finished` says that it is done. `scratch` is on from the start of an interview without a prompt, and then `say()` sends `fresh: true` and the type of prompt. None of these is kept after a refresh. `kindOf()` keeps what the person said before there was a prompt, as the text in the message box. What Claude is told is `ASKING` and `PROMPT_HOW` in `prompter.js`. Just chat uses neither.

`voiceEdit` is the open profile: its boxes (`data`), the chat beside it (`talk`, `input`), how it is being built (`how`: `chat`, `interview` or `grill`) and its Undo steps. `sayBusiness()` asks Claude, and `fillBoxes()` decides what may go into the profile. What makes the three ways different is only `HOW` in `prompter.js`, which is added to the same instructions. The row of ways, the suggested answer and Skip this question are drawn by `waysStrip()`, `suggestion()` and `skipIt()`, for a prompt as well.

## The bar above the message box

Nothing runs while the page is still. Any sign of change (the page's own elements, a size, a scroll, typing) makes `tick()` look at every frame for a quarter of a second, and for as long as the box moves. `check()` runs at most five times a second: which box, its border (`frameOf()`), whether something of Claude's is over it (`covered()`), whether anything is typed, and light or dark. `arrange()` puts the bar and its message in place.

The buttons call `fromBar()` in library.js, which opens the ordinary screens: `askNew()` for Optimize, `newDesk()` for Add to library, or the saved prompt when there is one with the same text. The desk keeps the whole message (`was`) and the button (`way`). The same button on the same message goes back to that desk while it is unfinished. As long as `was` is exactly what is in Claude's box, the main button says it replaces the message, and `putIn()` swaps it.

## Moving the library

`panelAt` is where the person dragged it, counted from the middle of the window. `putPanel()` is the one place that moves the `dialog`, and keeps it in sight without changing `panelAt`. The grip is in the `dialog`, beside the `frame`, so drawing a screen again never takes it away during a drag. `panelRoom()` says how far it can go: never past the left or the top, so the grip is always in sight, and halfway out at the right and the bottom. At 760px wide and below, the `dialog` has no `loose` class, and then there is no grip and no dragging.

## The shadow root

Everything is drawn inside a shadow root, so claude.ai's styles and ours never touch. Styles are at the top of `library.js`. `look()` is the one place that decides light or dark, for the panel, its questions and its messages together.

## What is stored

In `chrome.storage.local`, on this computer only:

| Name | Holds |
|---|---|
| `library` | `{ version, openKey, folders: [{ id, name, prompts: [{ id, title, body, key, business, attach }] }] }`. `business: false` leaves the picked profile out. `attach` holds the ids of other profiles that always go with the prompt |
| `voices` | The profiles. Boxes are in `VOICE_FIELDS` in `data.js`, `kinds` says what a profile is, and `more` holds its own sections as `{ id, title, text }`. `custom` is never together with another kind, and such a profile has only a name and `more`. Versions that don't know it open it as a business with its sections. One without `kinds` is from before they existed, and is a business with its brand voice |
| `voiceId` | The profile picked last. Each tab then keeps its own |
| `versions:<id>` | Up to 50 earlier versions of a prompt, newest first |
| `draft:<id>` | An unfinished prompt or its answers. Shared between tabs, never in a backup |
| `used` | When each prompt was last used |
| `savedBy` | Which tab saved last, so a tab ignores its own saves |
| `theme` | `light` or `dark`, once the person has picked. Anything else means automatic. Never in a backup. The settings page keeps a copy in its own `localStorage`, so it opens in the right colors |
| `panel` | Where the person dragged the library: `{ x, y }`, counted from the middle of the window. Nothing when it was never moved. Never in a backup |
| `widget` | Where the person moved the bar above the message box: `{ x, y, below }`, counted from that box. Nothing when it was never moved. Never in a backup |
| `welcome`, `news` | Notices not seen yet |
| `backup` | How the automatic backup is doing: `{ on, at, name, problem }`. Nothing until the person was asked. `problem` is `access`, `gone` or `failed`. Never in a backup |

The key, the model, the thinking level and the OK are **not** here, because a script on claude.ai could read this storage. The library can ask for another model or level, but never reads or writes that place itself.

`library.version` is 2. `PLData.modernize()` converts version 1 once, and the result is saved at once. Backup files have their own number, now 3, and older ones still open.

## The backup file that updates by itself

It is an ordinary backup with two fields more: `saved`, when it was made, and `older`, up to five earlier copies, newest first. Versions before 2.5.0 read it and ignore those two. `PLData.nextBackup()` decides what is kept as an older copy, and `PLData.copies()` lists what can be restored.

1. **Setting it up** happens on the settings page, because Chrome opens its Save window only on a page of ours, after a click. The page writes the file the first time, then opens itself again and asks Chrome's question.
2. **After that** only `background.js` writes it, one save at a time, 3 seconds after the last change to `library`, `voices` or `versions:<id>`. It also looks when Chrome starts, and when Settings opens or closes.
3. **Each save** checks that Chrome still allows it, reads the file, writes it, and reads it back. Only then is `at` changed.

The handle, which is Chrome's way into the file, and what an old file held before Chrome emptied it, are in the database `prompts-handled-backup`. A script on claude.ai can't reach that.

## The finished text

`PLData.assemble()` returns the prompt in pieces and `finished()` joins them, so the preview shows exactly what goes in. Each profile is Markdown (`PLData.markdown()`) in a `<profile>` block: the picked one first, then the attached ones, then one line of instruction, then the prompt. A prompt with `{{Voice}}` in it gets the picked one at that spot instead.
