# How it works

Plain JavaScript in `extension/`, loaded by Chrome as it is.

## The files

| File | Runs in | Does |
|---|---|---|
| `library.js` | claude.ai, apart from the page's own scripts | The whole library: every screen, saving, the keyboard |
| `data.js` | same | Profiles, versions, backups, search, and building the finished text (`PLData`). No screens or storage, so Node can test it |
| `page.js` | same | A profile's page: from Markdown to what people see, and back from whatever the browser makes of their typing (`PLPage`) |
| `variables.js` | same | Reads blanks: `{{Name}}`, `{{Name = start}}`, `{{Name: a \| b}}` (`PLVars`) |
| `insert.js` | claude.ai's own page (`world: MAIN`) | Puts text in Claude's message box. It has to be in the page to reach Claude's editor |
| `background.js` | background | Toolbar button, settings requests, and every request to Claude |
| `claude.js` | background | The only file that talks to Anthropic. Models, errors in plain words, streaming, and reading and searching the web, which Anthropic does |
| `prompter.js` | background | What Claude is told, what may be sent (`readJob`), and the shape of its answers |
| `keystore.js` | background | The API key, encrypted in its own database, the chosen model, and the person's OK (`TERMS`) |
| `settings.*` | the extension's own page | Adding, testing and removing the key |

## How the parts talk

- **library.js and insert.js:** page events `prompt-library:insert` and `prompt-library:result`, with an id. The answer is `ok`, `no-box` or `failed`. On anything but `ok`, the prompt is copied to the clipboard.
- **library.js and background.js:** small messages (`open-library`, `loaded`, `ai-ready`, `ai-agree`, `open-settings`), and one connection named `ai` for each request to Claude. Closing the connection stops the request. Three at most for each tab.
- **Trust:** background.js accepts `ai` connections only from claude.ai's top frame, and key requests only from the settings page. `readJob` lets through only the fields it knows.

## The screens in library.js

`view` is one of `closed`, `home`, `desk`, `profiles`, `profile`, `past`, `organize`. `render()` draws the current one from scratch. `keepPlace(render)` does the same without losing the cursor or scroll position.

A **desk** is one open prompt: its text, what was typed in its blanks (`values`), the chat about it (`talk`), and its Undo and Redo steps. `desks` holds every prompt opened in this tab, which is why going back and forth loses nothing. The functions to know:

| Function | Answers |
|---|---|
| `dirty(d)` | Does it differ from what was saved? |
| `unfinished(d)` | Should it be listed under "Not finished"? |
| `worth(d)` | Should it survive a refresh? |
| `meetSaved(d)`, `meetNewer(d)` | The saved prompt changed or was deleted elsewhere. What now? |
| `putIn()` | The checks before a prompt goes into the chat |

`voiceEdit` is the open profile, and `edits` holds every one that isn't finished, the way `desks` does for prompts. Its `step` is the screen: `page` (the chat with the page beside it) or `try`. Every request about a profile goes through `askAbout()`, and carries on when the person leaves the screen.

| Step | What Claude is asked (mode in `prompter.js`) |
|---|---|
| `page` | `talk`: do what the newest message asks, change the page, and ask the next question. When something should be looked up, `research` follows: a separate request, and the only one that can search |
| `try` | `try`: the exact text a chat would get. Then `check`, a separate request that looks for what could have come from anyone. Then `fix` |

A turn in `chat` has `from` and `text`, and sometimes: `sent` (what Claude is told, when that is more than what is shown), `read` (pages it opened), `wants` (something to look up, with a Search button), and `found`, `on` and `open` (what a search gave, what is ticked, and whether it still waits for an answer). `sayPage()` sends a message, `lookUp()` searches, and `useFound()` tells Claude what was confirmed.

The page is a `contenteditable` element (`editorOf()`), made once and moved from drawing to drawing so the cursor stays. `PLPage.read()` turns it into Markdown after every key. Pasting goes through the paste listener at the bottom, because keys and pasting never reach elements while the library is open.

Everything is drawn inside a shadow root, so claude.ai's styles and ours never touch. Styles are at the top of `library.js`.

## What is stored

In `chrome.storage.local`, on this computer only:

| Name | Holds |
|---|---|
| `library` | `{ version, openKey, folders: [{ id, name, prompts: [{ id, title, body, key, business }] }] }`. `business: false` leaves the profile out |
| `voices` | The profiles: `{ id, name, page, folder, key }`. `page` is Markdown |
| `voiceFolders` | Folders of profiles: `{ id, name }` |
| `voiceId` | The profile picked last. Each tab then keeps its own |
| `voiceUsed` | When each profile was last used |
| `half:<id>` | An unfinished profile, with its chat. Never used in a prompt, never in a backup |
| `versions:<id>` | Up to 50 earlier versions of a prompt, newest first |
| `draft:<id>` | An unfinished prompt or its answers. Shared between tabs, never in a backup |
| `used` | When each prompt was last used |
| `savedBy` | Which tab saved last, so a tab ignores its own saves |
| `welcome`, `news` | Notices not seen yet |

The key, the model and the OK are **not** here, because a script on claude.ai could read this storage.

`library.version` is 2. `PLData.modernize()` converts version 1 once, and the result is saved at once. Businesses from before 2.1.0 had a box for each thing (`VOICE_FIELDS`). `PLData.modernVoices()` turns them into pages, also once. Unfinished profiles from 2.1.0 had separate steps, and `PLData.oneChat()` turns those into one chat. Backup files have their own number, now 4, and older ones still open.

## The finished text

`PLData.assemble()` returns the prompt in pieces and `finished()` joins them, so the preview shows exactly what goes in. The profile goes first in a `<profile>` block, then a few lines of instruction (`LEAD`), then the prompt. A prompt with `{{Voice}}` in it gets the profile at that spot instead. `{{Business name}}`, `{{Website}}` and `{{Your name}}` fill in from lines on the page that start with "Business name:", "Website:" and "Who signs:" (`lineOf()`).
