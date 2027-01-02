# What's next

Work from the top. Take an item out when it is done, and say so in `CHANGELOG.md` if people will notice.

## 1. Confirm 2.8.0 on the real claude.ai

The tests use a stand-in page and a fake Claude, so these need a person in Chrome with a real key:

- [ ] Back up, update, and check that every old prompt is still there and reads right.
- [ ] Put a prompt in an empty box, then below something already typed. Nothing sends by itself, also when Enter is pressed twice.
- [ ] The bar above the message box, on a new chat, in a running chat and in a project: it sits just above the border, covers nothing, follows the box when it grows or the sidebar opens, and goes away under Claude's windows and menus.
- [ ] The same on claude.ai/code, on the start screen and in a session. Its real markup could not be checked, so look whether the bar finds the right box at all, before and after clicking in it.
- [ ] Press Optimize on a real message: the create screen opens with it, and nothing is sent yet. Write it with Haiku 5.5, save and replace the message, Undo, and press Enter twice right after. Try it with a list and with a file attached too.
- [ ] Add to library from the bar, and press it again on the same message. Drag the bar with a mouse and by touch, refresh, and check that it is where it was left.
- [ ] Drag the library by its grip and by the empty part of its top bar, with a mouse and by touch. Close it, refresh, and check that it is where it was left, also in a smaller window. Press the grip twice.
- [ ] Set up the automatic backup in regular Chrome, on Windows and on a Mac. Chrome should offer "Allow on every visit". Close Settings, change a prompt, wait ten seconds, and check in Settings that the last backup is from just now. Do it once more after quitting Chrome.
- [ ] Delete the backup file and change a prompt. The note "Backups stopped" should appear. Press Fix.
- [ ] On a second computer, or in another Chrome profile, use "I already have a backup" with that file. Check that everything came back and that the file still updates.
- [ ] Keep the file in a Google Drive folder for a day and check that it keeps updating.
- [ ] In Settings, test the key with Haiku 5.5, the standard choice. Then have Claude write a prompt with variables, change it by chat twice, fill it in, change it again, and use it.
- [ ] Switch to Sonnet 5.6 and Opus 5.6 under the message box and send something with each. Check that it stays on the last one after a refresh.
- [ ] Right beside it, send the same thing on Low, High and Max with each model. Check that every one gives a whole answer, that Max also finishes when it thinks for more than five minutes, and what it costs in the Claude Console.
- [ ] Turn Dark mode on and off, refresh, then pick Same as Claude in Settings.
- [ ] New prompt: have Claude write one with Auto and one with each type. Use the result of each, and check that it does better than a plain request.
- [ ] Make it better, including answering Claude's questions.
- [ ] Add a profile by typing only, and save it.
- [ ] Build a business profile with Just chat: ask Claude to look it up. Check that what it filled in is true, that the "Found on" links open the right pages, and what the searches cost in the Claude Console. Try a name that several businesses share.
- [ ] Do both at once: type in a box while Claude works, then ask for a change, then Undo.
- [ ] Build one profile with Quick interview and one with Grill me, as a persona or a brand voice. Check that it asks one thing at a time, that the suggested answers hold no made-up facts, that vague answers are pushed back in Grill me, and that it ends by itself. Haiku 5.5 is the standard choice, so try it with that first.
- [ ] Write one new prompt with Quick interview and improve a saved one with Grill me. Check that the first version comes early, that every answer ends up in the text, that variables and facts stay, and that it ends by itself. Start with Haiku 5.5.
- [ ] Pick Custom and have Claude build a profile for something that is no business, persona or brand voice, such as how you answer reviews. Check that the sections fit, that it asks what the profile is for when you don't say, and that it stays Custom.
- [ ] Attach two profiles to a prompt and use it.
- [ ] Fill in the empty boxes from a writing sample.
- [ ] Organize with Claude: agree to a few steps, then Undo.
- [ ] Refresh halfway through a prompt and carry on.
- [ ] With more folders than fit, scroll them with the wheel. New folder, Settings and the other options stay in place.

Turn anything that fails into a test before fixing it.

## 2. Get 2.8.0 ready for the store

See `docs/release.md`: privacy policy in both places, listing, privacy answers, screenshots.

## 3. When the store version is live

- [ ] Put the store link on the "Add to Chrome" buttons at digitalbeacon.one/prompts-handled/.
- [ ] Automatic publishing from GitHub. It was planned for after the first approval. Scripts for it were made with 1.7.1 and are in the file "Prompts Handled Handoff 1.7.1.zip", which isn't in this repository.

## Ideas, not decided

These came out of testing. Ask the owner first.

- Keep the chat about a prompt after a refresh.
- Show names instead of `{{ }}` inside the text editor too.
- A way to use the Claude features without an API key, by putting the request in the open chat.
