# Prompts Handled

A Chrome extension for claude.ai by Digital Beacon. People save their own prompts, each one carries their profiles (a business, a persona, a brand voice, or a mix), and Alt+Q puts the finished prompt in Claude's message box. Plain JavaScript, no build step: `extension/` is exactly what ships.

## Commands

```
npm run setup          once: installs the test tools and a browser
npm run test:unit      about a second
npm run test:browser   about a minute: the real extension in a real browser
npm test               both
npm run shots          pictures of the main screens in shots/, light, dark and narrow
npm run pack           makes both zips in dist/
```

In a Claude Code cloud session, run `npm ci` instead of `npm run setup`. The browser is already there.

## Read before you change things

| Changing | Read |
|---|---|
| Anything a person sees or does | `PRODUCT.md`, then `DESIGN.md` |
| Any code in `extension/` | `docs/architecture.md` |
| Something that looks odd or unnecessary | `docs/decisions.md`. It is probably there for a reason |
| A test, or adding one | `docs/testing.md` |
| A release, the store, the privacy policy | `docs/release.md` |
| What to work on | `docs/next.md` |

## Never

1. **Never send a message for the person.** The extension fills the message box. Pressing send is theirs. A held or doubled Enter must not reach Claude's page.
2. **Never lose what someone typed or saved.** Libraries, businesses, versions and backups from every 1.x version must keep working. Storage changes need a one-time conversion and a test.
3. **Never send more to Anthropic than the consent screen lists.** When Claude works on a prompt, who signs and the writing samples stay out, and a profile that is unticked or not attached isn't sent at all. Organize never sends a profile. If the list has to grow: change the consent text, raise `TERMS` in `keystore.js`, and update the privacy policy.
4. **Never let the API key reach claude.ai's page or `chrome.storage`.** It lives in `keystore.js`, and only the settings page may save it.
5. **Never add a permission, a remote script, analytics or another server.** The store listing and privacy policy promise this.
6. **Never move, rename or delete `index.html` or `.nojekyll`.** They are the live privacy page (see `docs/release.md`).
7. **Never put keys, customer names or real prompts in this repository.** It is public. Use made-up businesses such as Rivera Plumbing.

## How to work here

- **Reproduce first.** For a bug, write the test that fails, then fix it. For a screen, try it with the keyboard and the mouse, and go back and forth the way a busy owner would.
- **Look at it.** After any change to a screen, run `npm run shots` and open the pictures of the screens you changed, in light, dark and narrow. Before a release, open all of them.
- **Keep it small.** No frameworks and no new packages in `extension/`. Ten plain lines beat a dependency. Match the style around you: short functions, and comments that say why.
- **Test on the real site before a release.** The tests use a stand-in for claude.ai and a fake Claude. Say clearly what was only tested there.
- **Finish properly.** `npm test` passes, `CHANGELOG.md` says what changed for the person using it, and docs that are no longer true are corrected.

## Words people see

- Write for a business owner who isn't technical. Short, plain and specific.
- Say: blank, profile, prompt, put in chat, fill in. Don't say: variable, token, insert, modal. Say "brand voice", never "voice" alone. (In the code, a profile is still called a `voice`, and its screen `business`.)
- Never show `{{ }}` outside the text editor.
- An error says what happened and what to do next. Nothing typed is lost.
- No em dashes. Use commas, colons, periods or parentheses.

## Git

- Work on a branch. Open a pull request when asked. `main` is also what the public privacy page is served from.
- A version number changes in three places together: `extension/manifest.json`, `package.json` and the top of `CHANGELOG.md`. A test checks this.

## Reporting back

The owner asked for these four rules. They come before everything else in this section:

1. **Answer first.** The first sentence answers what was asked. A yes or no question gets a yes or a no.
2. **Do the one thing asked, then stop.** No extra projects, and no lists of chores.
3. **Ask before assuming something that matters,** such as what is on the owner's computer or what they have agreed to. Say what wasn't checked.
4. **Show the result in plain words.** When the owner has to do something, give one step and wait.

Digital Beacon decides what the product does. Explain results in plain words, without code talk. Lead with what works and what doesn't, and give steps that can be followed one at a time. To try a build by hand, copy the new files over the installed folder (see "Updating" in `README.md`).
