# Releasing

## Where things stand

- **1.7.1** was handed in to the Chrome Web Store on December 31, 2026: Unlisted, and set to publish by itself once approved. Check the dashboard for where it is now.
- **2.8.0** has not been handed in. The list below comes first.

## Before 2.8.0 goes to the store

1. **Try it on the real claude.ai** with a real key. The steps are in `docs/next.md`.
2. **Update the privacy policy.** `index.html` on the working branch describes 2.8.0, and goes live when that is merged to `main`. Put the same text on digitalbeacon.one on the same day. The changes since 1.7.1 are listed below.
3. **Update the store listing and its privacy answers.** They use the word "voice" and describe screens that are gone. New answers are below.
4. **New screenshots and a new store icon,** because every screen changed, and the teal is gone. Use `extension/icon128.png`. Any promotional pictures in the dashboard, and pictures of the extension on digitalbeacon.one, need replacing too if they show the teal.

Hand in 2.8.0 only when the policy is already live. The policy promises that it changes when the extension does.

## Each release

1. Change the version in `extension/manifest.json`, `package.json` and `CHANGELOG.md`.
2. `npm test`, then `npm run shots` and look at all the pictures.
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

**What 2.8.0 changes in the policy, compared with 1.7.1:**
- **New:** if the person turns on automatic backup, a copy of their prompts, earlier versions and profiles is kept in a file they pick, and updated when something changes. The key and unfinished prompts are never in it. If they keep it in a folder that syncs, that service gets a copy. Digital Beacon doesn't.
- "Customer voices" become businesses. They also hold who signs, why people pick the business, and facts to get right.
- Also kept in the browser: unfinished prompts and the answers typed into them, and when each prompt was last used. If the person picks light or dark, that too.
- Folder names are no longer sent when Claude writes, improves or changes a prompt. Only Organize with Claude sends them.
- "Chat with your library" is now "Organize with Claude". "Variable names" in the list of what it sends is now "names of the variables". It is the same information. "Fill in a voice from writing samples" is now part of a chat beside the business form.
- **New:** when Claude writes or changes a prompt, what the person saved about the picked business is sent to Anthropic too. Who signs and the writing samples are left out, and the whole business is left out when it is unticked for that prompt. Organize never sends it.
- **New:** when a person fills in a business with Claude, the whole form and the chat are sent to Anthropic. Claude may search the web and read pages it finds. Anthropic runs the searches, and they can contain things like the business's name, town, website and kind of work. The extension itself still contacts only Anthropic.
- **New:** businesses are now profiles. A profile can also describe a persona (a kind of person) or a brand voice, and hold sections the person names. Several can be attached to one prompt. When Claude works on that prompt, all of the ones that go with it are sent, without who signs and the writing samples. The chat that builds a profile can be a long interview, and all of it is sent with each message.
- **New:** a small bar above Claude's message box. Optimize and Add to library open what is typed in that box in the extension. That sends nothing. When the person then asks Claude to write or change it, it is sent like any other prompt, with the profiles that go with it. A profile that was already in the message is left out. Where the bar and the library were moved to is kept in the browser.
- Everyone is asked to agree again, because the list grew (`TERMS` 5).
- The message box is read to check that a prompt arrived, and when the person presses "Use what's in Claude's message box", Add to library, Optimize, or the buttons that replace the message and undo that. Before a press, the small bar only looks at whether anything is typed, on that computer. Nothing is kept or sent before a press.
- A finished prompt is also copied when the person presses the copy icon next to Put in chat, not only when the message box doesn't take it.
- The clipboard is no longer read by a button. The extension only sees what the person pastes.

## Store listing for 2.8.0 (draft, not approved)

The short description comes from `extension/manifest.json`. It said "Stored only in this browser", which isn't true for someone who turns on the backup:

```
Your own prompts, with your business in them, one shortcut away. Works with Claude. Stored in this browser.
```

To add to the long description:

```
Keep your prompts and profiles safe. Pick a place for a backup file once, and it updates by itself whenever you change something. It also holds a few older copies, so you can go back if you delete something by accident. The file stays where you put it. We never receive it.
```

## Store privacy answers for 2.8.0 (draft, not handed in)

**Single purpose**

```
Save reusable prompts, fill in what changes each time, and put the finished prompt in the message box on claude.ai. The optional AI features write, change and organize those same prompts, improve a prompt typed in the message box, and help build the profiles that go with them.
```

**storage**

```
Saves the user's prompts, folders, shortcuts, earlier versions, unfinished prompts, and the profiles they write about their business, customers or brand voice, so they are there the next time. This is kept in the browser. If the user turns on automatic backup, a copy is also saved to a file the user picks on their own computer.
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
The extension works only on claude.ai. It shows the prompt library there and puts the prompt the user picked into the message box. It shows a small bar above the message box, which checks whether anything is typed there. It reads the message box to check that the prompt arrived, and when the user presses a button to save or improve what they typed there. It doesn't collect conversations.
```

**Remote code:** No.

**Data usage:** personally identifiable information, authentication information, personal communications, website content. These were ticked for 1.7.1 and still fit.
