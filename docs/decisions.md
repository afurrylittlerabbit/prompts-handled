# Why it is the way it is

Read this before removing something that looks unnecessary. Most of it was learned from a real failure.

## The product

- **One screen for each prompt.** In 1.7.1, using, editing, improving and chatting were separate screens, and moving between them lost work. There were six ways to ask Claude for help with a prompt. Don't add a second place to do the same thing.
- **A profile can be built both ways, on one screen.** Typing works alone, without a key. The chat beside it changes the same boxes. People can mix them, so an answer never touches a box that was typed in while Claude worked, and changes a full box only when the person's message did. The owner asked for both. Don't replace one with the other.
- **Three ways to chat, and no more.** Just chat, Quick interview and Grill me are what the owner asked for. Grill me follows the owner's own grill-me skill, adapted to profiles: one question at a time, a recommended answer with each, and look it up instead of asking.
- **A suggested answer never holds a fact only the person knows,** such as a price. One press accepts it, so a guess there would end up in front of customers.
- **A profile is boxes on screen and Markdown in the chat.** The boxes keep who signs and the writing samples apart, so those can stay out of what is sent when Claude works on a prompt. Anything that fits no box gets a section of its own.
- **A new persona or brand voice doesn't become the picked profile** when there is one already. It would quietly replace the business in every prompt.
- **One model for everything, the last one picked.** The owner wanted to switch in any chat without having to keep switching. So there is no model for each chat, and Settings shows the same choice. The price marks (`$`, `$$`, `$$$`) only compare the models. They are never amounts.
- **The model can't be switched while Claude works in that chat.** What is running keeps its model, and a button that already names the next one would be wrong about it.
- **Nothing Claude finds is saved by itself.** Many businesses share a name, and these words go to real customers.
- **The picked profile is included by default.** In 1.7.1 it only went in if someone knew to add `{{Voice}}`. Almost nobody would.
- **No single-letter shortcuts.** Typing "review" used to run the prompt on row R. The rest of the word landed in Claude's box, and Enter sent it. Letters now always go to the search box.
- **Leaving never asks.** Unfinished prompts wait on the first screen. Only a half-filled profile asks, because it isn't kept.
- **Empty blanks stop it once.** A second press puts the prompt in with `[Name]` showing, so the gap is visible.
- **Selected words become today's answer, not the default.** If "Dana" became the starting value, the next customer's email could go out with her name in it. Answers are cleared after use for the same reason, with "Use your last answers" to bring them back.
- **Enter on "Ask Claude to write this prompt" only fills the box.** A typing mistake plus Enter used to pay for a request.

- **One backup file that updates itself, with older copies inside it.** The owner didn't want Documents to fill up. The copies are there so that deleting something by accident can't overwrite the only good one.
- **There is one backup, not two.** Back up now and the automatic saves go to the same file. A button that put separate copies in Downloads, next to a file that updates itself, confused the owner. A separate file is made only in a browser that can't keep one up to date, and right before everything gets replaced when no backup was set up.
- **Restoring never turns on automatic backup, and never changes the file.** They are two different wishes.
- **The backup is offered once.** Not now leaves only a small note. The examples that come with the extension don't count as prompts worth a question.

## The code

- **Enter is swallowed for half a second after a prompt goes in** (`closedBy`, `closedAt`). Otherwise a double press sends the message. It counts from when the text landed, because long prompts take time.
- **Enter does nothing for half a second after Enter in a menu** (`chosenAt`). Picking a model puts the cursor back in the message box, so a double press would send a half-written message and cost money.
- **Warnings ignore a second press for 600 ms** (`warnedAt`), so a double click can't skip them.
- **`insert.js` uses the editor first, typing second.** The second way runs only if the first changed nothing, so text is never doubled. Deleting text with a divider in the box could count as Enter and send, so in that case it adds below instead.
- **The next prompt replaces the last only while that is all there is in the box.** It remembers the exact text it put in, not the box.
- **After typed words, the prompt goes below the last block,** never inside a list, quote or code block.
- **Drafts are saved every 1.5 seconds and when the page closes.** Another tab can hold a copy (`away`), and it must give way to what was saved.
- **Undo puts back only what was deleted,** so it still works after another tab has saved.
- **The business travels beside a prompt, never inside it.** Claude gets it as its own field (`aboutBusiness()`) and is told not to copy its facts into the text, because it is added above the prompt anyway and can be switched. `withoutBusiness()` also removes it from text pasted back in.
- **The web tools are called `direct`.** Otherwise the results pass through a code step and we couldn't check which pages were really found. A link Claude gives that no search or page returned is dropped.
- **Only the last piece of text in an answer counts.** Around a search, Claude can write other text first. A long search also comes back in parts (`pause_turn`), and has to be handed back exactly as it came.
- **Blanks are named by what they ask for (`pl-fill-...`), not by position.** With positions, a blank added by Claude moved what was being typed into the wrong box.
- **The folder inside the zip is called "Prompt Library For Claude Chrome Extension".** That is the name on people's computers, so copying over it updates it.
- **The toolbar button opens the library even in a tab from before the install.** It reloads the tab and opens once it has loaded (`open:<tab>`).

- **The backup's Save window is never pointed at an old file without reading it first.** Chrome empties a file the moment it is picked there, before any of our code runs. So "I already have a backup" opens the file, keeps what it held (`BackupFile.keep`), and only then asks to save over it.
- **The settings page opens itself again right after a file is picked.** Only then does Chrome offer "Allow on every visit". Without that, access ends when the page closes, and the background can't save.
- **The settings page writes the first save, not the background.** When the background did, it held on to the file. Chrome then saw no reason to ask, and access ended with the page.
- **The file is read before every save.** When it was moved or deleted, Chrome would quietly make a new one, and the person would think their own file was still being updated.
- **The note about a backup that stopped never shows a time as if it worked.** `at` changes only after the file was written and read back.

## Known limits

- If someone picks an old backup in the normal Save window and presses Replace, that file is emptied by Chrome. We can only warn about it, next to the button.
- If Chrome shows only Allow and Don't allow, the backup runs until Settings is closed. The next time, Chrome offers "Allow on every visit" again.
- The chat about a prompt isn't kept after a refresh. Its text is.
- If two tabs have the same unfinished prompt on screen, the last one typed in wins.
- Opening a 2.0.0 library in 1.7.1, restoring a backup there and coming back converts `{{Customer name}}` a second time.
