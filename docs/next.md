# What's next

Work from the top. Take an item out when it is done, and say so in `CHANGELOG.md` if people will notice.

## 1. Confirm 2.2.0 on the real claude.ai

The tests use a stand-in page and a fake Claude, so these need a person in Chrome with a real key:

- [ ] Back up, update, and check that every old prompt is still there and reads right.
- [ ] Open each old business, now a profile. Everything that was in its boxes is on the page.
- [ ] Put a prompt in an empty box, then below something already typed. Nothing sends by itself, also when Enter is pressed twice.
- [ ] In Settings, test the key with Haiku 5.5, the standard choice. Then have Claude write a prompt with blanks, change it by chat twice, fill it in, change it again, and use it.
- [ ] Make it better, including answering Claude's questions.
- [ ] Write a profile yourself. Type, paste from a Word document or an email, and use Heading, Bold and List. Save it, open it again, and check that it looks the same.
- [ ] New profile: say "everything is on" and your website. Does Claude read the right pages? Is everything on the page true, and is anything there that isn't on your site?
- [ ] Carry on for at least ten answers. Does each question build on your last answer? Does Claude suggest answers, praise, or ask twice? Leave halfway, refresh, and carry on.
- [ ] Give the link of a public GitHub project, and then of a private one. Claude should read the first, and say it can't open the second.
- [ ] Ask it to look something up about you. Open each source. Is it really about you, and does it say that? Untick one thing, and check that it stays off the page.
- [ ] Say something that doesn't ask for a search. None should start.
- [ ] Look up in the Claude Console what one profile cost, with reading and searching.
- [ ] Do one profile that has nothing to do with business.
- [ ] Try it on something real. Are the parts it points out really the ones that don't sound like you? Fix the page and try again.
- [ ] The same prompt with and without the profile. The difference should be easy to see. If Haiku's pages are weak, compare with Sonnet 5.6.
- [ ] Organize with Claude: agree to a few steps, then Undo.
- [ ] Refresh halfway through a prompt and carry on.
- [ ] With more folders than fit, scroll them with the wheel. New folder, Settings and the other options stay in place.

Turn anything that fails into a test before fixing it.

## 2. Get 2.2.0 ready for the store

See `docs/release.md`: privacy policy in both places, listing, privacy answers, screenshots.

## 3. When the store version is live

- [ ] Put the store link on the "Add to Chrome" buttons at digitalbeacon.one/prompts-handled/.
- [ ] Automatic publishing from GitHub. It was planned for after the first approval. Scripts for it were made with 1.7.1 and are in the file "Prompts Handled Handoff 1.7.1.zip", which isn't in this repository.

## Ideas, not decided

These came out of testing. Ask the owner first.

- Keep the chat about a prompt after a refresh.
- Show names instead of `{{ }}` inside the text editor too.
- A way to use the Claude features without an API key, by putting the request in the open chat.
