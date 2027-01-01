# Releasing

## Where things stand

- **1.7.1** was handed in to the Chrome Web Store on December 31, 2026: Unlisted, and set to publish by itself once approved. Check the dashboard for where it is now.
- **2.0.0** and **2.1.0** were never handed in. 2.2.0 replaces them.
- **2.2.0** has not been handed in. The list below comes first.

## Before 2.2.0 goes to the store

1. **Try it on the real claude.ai** with a real key. The steps are in `docs/next.md`.
2. **Update the privacy policy on digitalbeacon.one.** `index.html` here already describes 2.2.0, and goes live when it is merged to `main`. The other address still needs the same text.
3. **Update the store listing and its privacy answers.** They use the word "voice" and describe screens that are gone. New answers are below.
4. **New screenshots and a new store icon,** because every screen changed, and the teal is gone. Use `extension/icon128.png`. Any promotional pictures in the dashboard, and pictures of the extension on digitalbeacon.one, need replacing too if they show the teal.

Hand in 2.2.0 only when the policy is already live. The policy promises that it changes when the extension does.

## Each release

1. Change the version in `extension/manifest.json`, `package.json` and `CHANGELOG.md`.
2. `npm test`, then `npm run shots` and look at the pictures.
3. Try it on the real claude.ai: open, use a prompt, have Claude write one, change it, put it in. Nothing may send by itself.
4. `npm run pack`. Upload `dist/Prompts Handled Store <version>.zip` in the dashboard.
5. Merge to `main`.

The owner fills in the dashboard himself. Chrome doesn't let other extensions work on that page.

## The privacy policy lives in two places

| Where | Used by |
|---|---|
| https://digitalbeacon.one/prompts-handled/privacy/ | The store listing and the extension's Settings page |
| `index.html` here, shown at https://afurrylittlerabbit.github.io/prompts-handled/ | The first address that was used |

Keep the two the same. `.nojekyll` switches off GitHub's page builder, which would read the `{{ }}` in these documents as its own commands and could stop the page from updating.

**What 2.2.0 changed in the policy, compared with 1.7.1:**
- "Customer voices" are now profiles: pages that can hold anything the person puts on them.
- Also kept in the browser: unfinished prompts and their answers, unfinished profiles with the whole chat, and when each prompt and profile was last used.
- **New:** when Claude writes or changes a prompt, the whole picked profile is sent to Anthropic too, including names and examples on it. It is left out when it is unticked for that prompt. Organize never sends it.
- **New:** when a person makes, changes or tries a profile with Claude, its page and that conversation are sent. Claude may open pages on a site the person gives. When the person asks it to look something up, it also searches the web and opens pages it finds. Anthropic does that. The extension itself still contacts only Anthropic.
- "Chat with a prompt" also sends the folder names. "Chat with your library" is now "Organize with Claude" and sends the same as before.
- Everyone is asked to agree again, because the list grew (`TERMS` 4).
- The message box is read in two cases: to check that a prompt arrived, and when the person presses "Use what's in Claude's message box".
- A finished prompt is also copied when the person presses the copy icon.
- The clipboard is no longer read by a button. The extension only sees what the person pastes.

## Store privacy answers for 2.2.0 (draft, not handed in)

**Single purpose**

```
Save reusable prompts, fill in what changes each time, and put the finished prompt in the message box on claude.ai. The optional AI features write, change and organize those same saved prompts, and help write the profiles that go with them: pages that say how the user does things.
```

**storage**

```
Saves the user's prompts, folders, shortcuts, earlier versions, unfinished work, and their profiles (pages about how they do things), so they are there the next time. This is kept in the browser.
```

**unlimitedStorage**

```
Prompts can be longer than 10,000 characters, and earlier versions of each prompt are kept. This stops a large library from hitting the normal storage limit and losing work.
```

**clipboardWrite**

```
If the finished prompt can't be put in the message box, it is copied to the clipboard so the user can paste it. The user can also press a copy button to copy the finished prompt. Nothing is copied unless the user picks a prompt or presses that button.
```

**Host permission (claude.ai)**

```
The extension works only on claude.ai. It shows the prompt library there and puts the prompt the user picked into the message box. It reads the message box to check that the prompt arrived, and when the user presses a button to turn what they typed there into a saved prompt. It doesn't collect conversations.
```

**Remote code:** No.

**Data usage:** personally identifiable information, authentication information, personal communications, website content. These were ticked for 1.7.1 and still fit.
