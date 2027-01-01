# What's next

Work from the top. Take an item out when it is done, and say so in `CHANGELOG.md` if people will notice.

## 1. Confirm 2.0.0 on the real claude.ai

The tests use a stand-in page and a fake Claude, so these need a person in Chrome with a real key:

- [ ] Back up, update, and check that every old prompt is still there and reads right.
- [ ] Put a prompt in an empty box, then below something already typed. Nothing sends by itself, also when Enter is pressed twice.
- [ ] In Settings, test the key with Haiku 5.5, the standard choice. Then have Claude write a prompt with blanks, change it by chat twice, fill it in, change it again, and use it.
- [ ] Make it better, including answering Claude's questions.
- [ ] Add a business by typing in the form only, and save it.
- [ ] Add a business by chatting: ask Claude to look it up. Check that what it filled in is true, that the "Found on" links open the right pages, and what the searches cost in the Claude Console. Try a name that several businesses share.
- [ ] Do both at once: type in a box while Claude works, then ask for a change, then Undo.
- [ ] Fill in the empty boxes from a writing sample.
- [ ] Organize with Claude: agree to a few steps, then Undo.
- [ ] Refresh halfway through a prompt and carry on.
- [ ] With more folders than fit, scroll them with the wheel. New folder, Settings and the other options stay in place.

Turn anything that fails into a test before fixing it.

## 2. Get 2.0.0 ready for the store

See `docs/release.md`: privacy policy in both places, listing, privacy answers, screenshots.

## 3. When the store version is live

- [ ] Put the store link on the "Add to Chrome" buttons at digitalbeacon.one/prompts-handled/.
- [ ] Automatic publishing from GitHub. It was planned for after the first approval. Scripts for it were made with 1.7.1 and are in the file "Prompts Handled Handoff 1.7.1.zip", which isn't in this repository.

## Ideas, not decided

These came out of testing. Ask the owner first.

- Keep the chat about a prompt after a refresh.
- Show names instead of `{{ }}` inside the text editor too.
- A way to use the Claude features without an API key, by putting the request in the open chat.
