# Testing

`npm run setup` once, then `npm test`. Nothing in the tests reaches the internet, and no API key is needed.

| Folder | Checks |
|---|---|
| `test/unit/data.test.cjs` | Blanks, the finished text, converting 1.x libraries and old businesses, a page and back, backups, search. `[P0]` and `[P1]` in a name mean someone would lose work or send the wrong thing |
| `test/unit/project.test.cjs` | Versions match, no new permissions, nothing sent anywhere but Anthropic, answer formats, contrast in light and dark |
| `test/browser/use.test.cjs` | Using and making prompts |
| `test/browser/claude.test.cjs` | Going back and forth with Claude, with a fake one answering |
| `test/browser/profile.test.cjs` | Making a profile in a chat and by hand, reading sites, searching and checking what was found, typing on the page, trying it out, and finding one among hundreds. The web pages and searches are fake too |
| `test/browser/insert.test.cjs` | The message box, on the same kind of editor claude.ai uses |

**Writing one:** `withLibrary({ seed, page, dark, size }, async (r) => { ... })` in `test/browser/helpers.cjs` opens the real extension. `r.p` is the page, `r.open()` opens the library, `r.box()` reads Claude's message box, `r.sent()` counts sends, `r.claude(answer)` adds a key and the fake Claude, and `r.calls()` shows exactly what would have been sent. Any error on the page fails the test.

To run the browser tests on a packed version, unzip it and set `EXT` to its folder.

**What the tests can't show:** whether claude.ai has changed its message box, how well the real Claude asks, writes and judges, and how it reads and searches the web. Only the real site shows that.
