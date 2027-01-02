# Prompts Handled

Your own prompts, with your profiles in them (your business, a persona, a brand voice), one shortcut away in Claude.

Press **Alt+Q** on claude.ai, pick a prompt, fill in what's different today, and it goes into the message box with your profiles already in it. You check it and press send.

A Chrome extension by [Digital Beacon](https://digitalbeacon.one/prompts-handled/). It works with Claude, and isn't made or endorsed by Anthropic.

## Install it by hand

You need Node 22 or newer to make the zip. If someone gave you the zip, start at step 2.

1. Run `npm run pack`. The zip is in `dist/`, named `Prompts Handled` and the version. (The one with `Store` in its name is for the Chrome Web Store.)
2. Unzip it and keep the folder somewhere permanent, such as Documents.
3. In `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the folder.
4. Refresh claude.ai and press **Alt+Q**.

**Updating:** press Alt+Q and click **Back up now** first (**Back up** before 2.5.0). Then copy the new files over the ones in the same folder, click the round arrow on the extension's card, and refresh claude.ai.

> Loading the extension from a different folder, or clicking **Remove**, starts with an empty library. Chrome ties saved prompts to the folder. Use **Back up now** and **Restore** to move them. If automatic backup was on, open Settings and press **I already have a backup**.

## Work on it

```
npm run setup    once
npm test         runs everything
```

Everything that ships is in `extension/`. There is no build step.

| Where | What |
|---|---|
| `extension/` | The extension |
| `test/` | Quick checks (`unit`), and the real extension in a browser (`browser`) |
| `scripts/` | Makes the zips and the screenshots |
| `docs/` | How it works, why it is that way, how to release it, what's next |
| `PRODUCT.md`, `DESIGN.md` | Who it's for, and how it should look and feel |
| `CLAUDE.md` | Instructions for Claude Code |
| `index.html` | The live [privacy policy page](https://afurrylittlerabbit.github.io/prompts-handled/). Don't move it |

## Start in Claude Code

Open this folder in Claude Code and say what you want in plain words, for example:

```
Read docs/next.md, then help me test 2.7.0 on the real claude.ai.
```
