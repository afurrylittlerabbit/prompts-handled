# How it works

Plain JavaScript in `extension/`, loaded by Chrome as it is.

## The files

| File | Runs in | Does |
|---|---|---|
| `library.js` | claude.ai, apart from the page's own scripts | The whole library: every screen, saving, the keyboard |
| `data.js` | same | Profiles, versions, backups, search, and building the finished text (`PLData`). No screens or storage, so Node can test it |
| `variables.js` | same | Reads blanks: `{{Name}}`, `{{Name = start}}`, `{{Name: a \| b}}` (`PLVars`) |
| `insert.js` | claude.ai's own page (`world: MAIN`) | Puts text in Claude's message box. It has to be in the page to reach Claude's editor |
| `background.js` | background | Toolbar button, settings requests, and every request to Claude |
| `claude.js` | background | The only file that talks to Anthropic. Models, errors in plain words, streaming, and the web search that Anthropic runs for a profile. Its `MODELS` is the only list of model names and price marks |
| `prompter.js` | background | What Claude is told, what may be sent (`readJob`), and the shape of its answers |
| `keystore.js` | background | The API key, encrypted in its own database, the chosen model, and the person's OK (`TERMS`) |
| `settings.*` | the extension's own page | Adding, testing and removing the key, and picking the model |
| `theme.js` | same | Light or dark on the settings page, set before the page is drawn |

## How the parts talk

- **library.js and insert.js:** page events `prompt-library:insert` and `prompt-library:result`, with an id. The answer is `ok`, `no-box` or `failed`. On anything but `ok`, the prompt is copied to the clipboard.
- **library.js and background.js:** small messages (`open-library`, `loaded`, `ai-ready`, `ai-model`, `ai-agree`, `open-settings`), and one connection named `ai` for each request to Claude. Closing the connection stops the request. Three at most for each tab. `ai-ready` answers with the picked model and the list to pick from, and `ai-model` switches it. The library waits for that answer before it opens a connection, so a message never goes to the model before.
- **Trust:** background.js accepts `ai` connections and `ai-model` only from claude.ai's top frame, and key requests only from the settings page. `ai-model` takes an id from `MODELS` and changes nothing else. `readJob` lets through only the fields it knows.

## The screens in library.js

`view` is one of `closed`, `home`, `desk`, `business`, `past`, `organize`. `render()` draws the current one from scratch. `keepPlace(render)` does the same without losing the cursor or scroll position.

A **desk** is one open prompt: its text, what was typed in its blanks (`values`), the chat about it (`talk`), and its Undo and Redo steps. `desks` holds every prompt opened in this tab, which is why going back and forth loses nothing. The functions to know:

| Function | Answers |
|---|---|
| `dirty(d)` | Does it differ from what was saved? |
| `unfinished(d)` | Should it be listed under "Not finished"? |
| `worth(d)` | Should it survive a refresh? |
| `meetSaved(d)`, `meetNewer(d)` | The saved prompt changed or was deleted elsewhere. What now? |
| `putIn()` | The checks before a prompt goes into the chat |

`voiceEdit` is the open profile: its boxes (`data`), the chat beside it (`talk`, `input`), how it is being built (`how`: `chat`, `interview` or `grill`) and its Undo steps. `sayBusiness()` asks Claude, and `fillBoxes()` decides what may go into the profile. What makes the three ways different is only `HOW` in `prompter.js`, which is added to the same instructions.

Everything is drawn inside a shadow root, so claude.ai's styles and ours never touch. Styles are at the top of `library.js`. `look()` is the one place that decides light or dark, for the panel, its questions and its messages together.

## What is stored

In `chrome.storage.local`, on this computer only:

| Name | Holds |
|---|---|
| `library` | `{ version, openKey, folders: [{ id, name, prompts: [{ id, title, body, key, business, attach }] }] }`. `business: false` leaves the picked profile out. `attach` holds the ids of other profiles that always go with the prompt |
| `voices` | The profiles. Boxes are in `VOICE_FIELDS` in `data.js`, `kinds` says what a profile is, and `more` holds its own sections as `{ id, title, text }`. One without `kinds` is from before they existed, and is a business with its brand voice |
| `voiceId` | The profile picked last. Each tab then keeps its own |
| `versions:<id>` | Up to 50 earlier versions of a prompt, newest first |
| `draft:<id>` | An unfinished prompt or its answers. Shared between tabs, never in a backup |
| `used` | When each prompt was last used |
| `savedBy` | Which tab saved last, so a tab ignores its own saves |
| `theme` | `light` or `dark`, once the person has picked. Anything else means automatic. Never in a backup. The settings page keeps a copy in its own `localStorage`, so it opens in the right colors |
| `welcome`, `news` | Notices not seen yet |

The key, the model and the OK are **not** here, because a script on claude.ai could read this storage. The library can ask for another model, but never reads or writes that place itself.

`library.version` is 2. `PLData.modernize()` converts version 1 once, and the result is saved at once. Backup files have their own number, now 3, and older ones still open.

## The finished text

`PLData.assemble()` returns the prompt in pieces and `finished()` joins them, so the preview shows exactly what goes in. Each profile is Markdown (`PLData.markdown()`) in a `<profile>` block: the picked one first, then the attached ones, then one line of instruction, then the prompt. A prompt with `{{Voice}}` in it gets the picked one at that spot instead.
