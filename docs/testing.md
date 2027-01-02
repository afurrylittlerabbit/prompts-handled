# Testing

`npm run setup` once, then `npm test`. Nothing in the tests reaches the internet, and no API key is needed.

| Folder | Checks |
|---|---|
| `test/unit/data.test.cjs` | Variables, the finished text, converting 1.x libraries, backups, search. `[P0]` and `[P1]` in a name mean someone would lose work or send the wrong thing |
| `test/unit/project.test.cjs` | Versions match, no new permissions, nothing sent anywhere but Anthropic, answer formats, contrast in light and dark |
| `test/browser/use.test.cjs` | Using and making prompts |
| `test/browser/claude.test.cjs` | Going back and forth with Claude, with a fake one answering |
| `test/browser/business.test.cjs` | Filling in a profile by hand, by chat, and both at once. The web searches are fake too |
| `test/browser/profile.test.cjs` | The three ways to build a profile, its own sections, and attaching profiles to a prompt |
| `test/browser/theme.test.cjs` | Light and dark: the switch, Settings, other tabs, and following the page |
| `test/browser/backup.test.cjs` | The backup that updates by itself: the offer, saving, older copies, saying no |
| `test/browser/backup-trouble.test.cjs` | The same, when things go wrong: a lost file, a failed save, an old file, moving it |
| `test/browser/model.test.cjs` | Switching between the Claude models and the thinking levels in every chat, and the model in Settings |
| `test/browser/interview.test.cjs` | Just chat, Quick interview and Grill me for a prompt: starting, switching, stopping, Undo, leaving before there is a prompt, small windows |
| `test/browser/type.test.cjs` | Picking the type of a new prompt: what each one sends, the keyboard, a refresh, small windows |
| `test/browser/widget.test.cjs` | The bar above the message box: where it goes, dragging it, what its buttons open and that they send nothing, replacing the message and Undo, Enter. Also on a page shaped like a Claude Code screen |
| `test/browser/panel.test.cjs` | Dragging the library: the grip, the top bar, the arrow keys, putting it back, other tabs, small windows |
| `test/browser/insert.test.cjs` | The message box, on the same kind of editor claude.ai uses |

**Writing one:** `withLibrary({ seed, page, dark, size }, async (r) => { ... })` in `test/browser/helpers.cjs` opens the real extension. `r.p` is the page, `r.open()` opens the library, `r.box()` reads Claude's message box, `r.sent()` counts sends, `r.claude(answer)` adds a key and the fake Claude, and `r.calls()` shows exactly what would have been sent. Any error on the page fails the test.

To run the browser tests on a packed version, unzip it and set `EXT` to its folder.

**The backup tests** can't open Chrome's own Save window or its question. `backup-tools.cjs` has stand-ins for those. The files are real, and emptied when they are picked, as Chrome does.

**What the tests can't show:** what Chrome's own file windows and its question look like and how long a yes lasts, whether claude.ai has changed its message box, what the screens of claude.ai/code are really built like, how well the real Claude answers, and what it finds when it searches. Only the real site shows that.
