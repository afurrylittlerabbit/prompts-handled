# Why it is the way it is

Read this before removing something that looks unnecessary. Most of it was learned from a real failure.

## The product

- **One screen for each prompt.** In 1.7.1, using, editing, improving and chatting were separate screens, and moving between them lost work. There were six ways to ask Claude for help with a prompt. Don't add a second place to do the same thing. The three ways to chat about a prompt are not a second place: they are three ways in the one chat, and the change lands in the same text with the same Undo.
- **A profile can be built both ways, on one screen.** Typing works alone, without a key. The chat beside it changes the same boxes. People can mix them, so an answer never touches a box that was typed in while Claude worked, and changes a full box only when the person's message did. The owner asked for both. Don't replace one with the other.
- **Three ways to chat, and no more.** Just chat, Quick interview and Grill me are what the owner asked for. Grill me follows the owner's own grill-me skill, adapted to profiles and prompts: one question at a time, a recommended answer with each, and look it up instead of asking.
- **The same three ways for a prompt, in the same small row above the chat.** The owner asked for it, and likes it there because it is out of the way and still right there. So no big cards and no extra step. Just chat is picked at the start and sends what it did before, to the letter.
- **An interview writes the prompt while it runs, not at the end.** The person can stop after any answer and use what is there. Every answer that changes the text is one step for Undo, and a question alone changes nothing.
- **Before the first version there are no tabs.** There is nothing to fill in yet, only the talk. After a refresh the talk is gone, as in every chat, so everything the person said in it is put back in the message box.
- **Pressing a way that already asked something costs nothing.** It only brings its question back. Otherwise looking at Just chat for a moment would pay for a new question.
- **A suggested answer never holds a fact only the person knows,** such as a price. One press accepts it, so a guess there would end up in front of customers.
- **A profile is boxes on screen and Markdown in the chat.** The boxes keep who signs and the writing samples apart, so those can stay out of what is sent when Claude works on a prompt. Anything that fits no box gets a section of its own.
- **A custom profile has only a name and sections.** When Claude fills another box anyway, it becomes a section. Who signs and the writing samples keep their own box even there, because sections are sent when Claude works on a prompt and those two never are. A box that was already filled in stays in sight after a switch to Custom.
- **A new persona, brand voice or custom profile doesn't become the picked profile** when there is one already. It would quietly replace the business in every prompt.
- **One model for everything, the last one picked.** The owner wanted to switch in any chat without having to keep switching. So there is no model for each chat, and Settings shows the same choice. The price marks (`$`, `$$`, `$$$`) only compare the models. They are never amounts.
- **The model can't be switched while Claude works in that chat.** What is running keeps its model, and a button that already names the next one would be wrong about it.
- **Four thinking levels, one choice for everything, and medium is the standard.** The owner asked for Low, Medium, High and Max beside the model, kept succinct. Medium is what each of the three models does when nothing is asked for, and it is what was always sent, so nobody notices a change. Anthropic has a fifth level between High and Max (`xhigh`), which the owner didn't ask for. Settings doesn't show the level.
- **Six types of prompt and Auto, only on a new prompt.** The owner approved this list. Sales, marketing, hiring and the like aren't on it: a sales email is Writing, and a bot for customers is Create an agent. Claude still has a general set of instructions for Auto, for what fits none of the six.
- **Make it better doesn't use the types.** The owner likes that screen as it is, so what it sends stayed the same to the letter. That is why `prompter.js` has both `TYPES` and `KINDS`.
- **The owner of the library decides about folders, not Claude.** Claude used to pick or make a folder for every new prompt, and that cluttered the list. Now a new prompt stays in the folder its menu shows, and Claude isn't even told the folder names. Only Organize suggests folders, because there the person asks for it and agrees to each step.
- **Nothing Claude finds is saved by itself.** Many businesses share a name, and these words go to real customers.
- **The picked profile is included by default.** In 1.7.1 it only went in if someone knew to add `{{Voice}}`. Almost nobody would.
- **No single-letter shortcuts.** Typing "review" used to run the prompt on row R. The rest of the word landed in Claude's box, and Enter sent it. Letters now always go to the search box.
- **Leaving never asks.** Unfinished prompts wait on the first screen. Only a half-filled profile asks, because it isn't kept.
- **The part that changes each time is called a variable, not a blank.** The owner chose the word because it says what it is. In the code it is still often `blank`.
- **Empty variables stop it once.** A second press puts the prompt in with `[Name]` showing, so the gap is visible.
- **Selected words become today's answer, not the default.** If "Dana" became the starting value, the next customer's email could go out with her name in it. Answers are cleared after use for the same reason, with "Use your last answers" to bring them back.
- **The bar above the message box has two buttons, and no more.** The owner asked for adding and optimizing right there next to the chat. Everything else is one shortcut away in the library, and our mark opens that while nothing is typed.
- **The bar's buttons open the real screens.** In 2.7.0 the bar had small cards of its own for optimizing and adding. The owner wanted Optimize to work exactly like the create screen, and the library to be dragged like the bar. So there is one place to write a prompt and one to save it.
- **Optimize sends nothing by itself.** It opens the create screen with the message in it, and Write it for me sends it. From there it is a prompt like any other, with its profiles and variables. A profile that was already in the message is taken out first.
- **The button says so before it replaces the message.** The message is still in Claude's box, and putting the prompt below it would leave it there twice. So the button replaces it, but only while the box holds exactly that message. It also says "Save and" when it saves, because people who only want to replace a message should know that the prompt goes in the library.
- **The library stays a window over the page that has to be closed,** also now that it can be dragged. Everything that keeps Enter and other keys away from Claude rests on that.
- **Claude's version never replaces the message by itself.** When something was typed in the meantime, the button says so first.
- **Enter on "Ask Claude to write this prompt" only fills the box.** A typing mistake plus Enter used to pay for a request.

- **One backup file that updates itself, with older copies inside it.** The owner didn't want Documents to fill up. The copies are there so that deleting something by accident can't overwrite the only good one.
- **There is one backup, not two.** Back up now and the automatic saves go to the same file. A button that put separate copies in Downloads, next to a file that updates itself, confused the owner. A separate file is made only in a browser that can't keep one up to date, and right before everything gets replaced when no backup was set up.
- **Restoring never turns on automatic backup, and never changes the file.** They are two different wishes.
- **The backup is offered once.** Not now leaves only a small note. The examples that come with the extension don't count as prompts worth a question.

## The code

- **Enter is swallowed for half a second after a prompt goes in** (`closedBy`, `closedAt`). Otherwise a double press sends the message. It counts from when the text landed, because long prompts take time.
- **Enter does nothing for half a second after Enter in a menu** (`chosenAt`). Picking a model or a thinking level puts the cursor back in the message box, so a double press would send a half-written message and cost money.
- **Keys pressed in the bar stop there, and Enter pressed there is swallowed for half a second afterwards.** Its buttons give the cursor back to Claude's box, where a second or held Enter would send.
- **`insert.js` decides which box the bar belongs to.** Two ways of finding it would sooner or later disagree, and then the bar would read one box and fill another.
- **The bar hangs on the border around Claude's editor,** not on the editor, or it would cover the top of the box. Its place is counted from the message box, from its top or bottom, whichever was closer, because the box moves and grows.
- **Undo after Replace my message puts back the editor's own document,** not its text, so a list comes back as a list.
- **A second press on the bar does nothing for half a second** (`cameAt`). It would land on whatever opened there: on a prompt in the list, in its text, or outside the library, which closes it.
- **The library is moved by changing what it is centered in** (`inset`), not with a transform, so it stays centered when its size changes, and menus still open beside their button.
- **The bar waits a moment before it goes away when there is no box.** Claude swaps its box for a new one now and then, and it would blink.
- **High and Max get more room and more time** (`roomFor` in `prompter.js`, `LONGEST_DEEP` in `claude.js`). Thinking counts toward the same limit as the answer, and a cut-off answer costs money and gives nothing. At Max, Anthropic advises up to the whole limit of 128,000, which is the same for all three models. A higher limit costs nothing by itself. An answer that long can take up to an hour, and ten minutes used to be the end. `QUIET` didn't have to change, because Anthropic keeps sending empty events while Claude thinks. Read on January 2, 2027 in Anthropic's pages about effort, thinking, rate limits and server timeouts.
- **A switch looks at both the model and the level** (`lost` in `pickWhich()`). They share one line of saves. If only the last one counted, a model that couldn't be saved would be forgotten as soon as a level was, and the message would go to the wrong one.
- **Warnings ignore a second press for 600 ms** (`warnedAt`), so a double click can't skip them.
- **`insert.js` uses the editor first, typing second.** The second way runs only if the first changed nothing, so text is never doubled. Deleting text with a divider in the box could count as Enter and send, so in that case it adds below instead.
- **The next prompt replaces the last only while that is all there is in the box.** It remembers the exact text it put in, not the box.
- **After typed words, the prompt goes below the last block,** never inside a list, quote or code block.
- **Drafts are saved every 1.5 seconds and when the page closes.** Another tab can hold a copy (`away`), and it must give way to what was saved.
- **Undo puts back only what was deleted,** so it still works after another tab has saved.
- **The business travels beside a prompt, never inside it.** Claude gets it as its own field (`aboutBusiness()`) and is told not to copy its facts into the text, because it is added above the prompt anyway and can be switched. `withoutBusiness()` also removes it from text pasted back in.
- **The web tools are called `direct`.** Otherwise the results pass through a code step and we couldn't check which pages were really found. A link Claude gives that no search or page returned is dropped.
- **Only the last piece of text in an answer counts.** Around a search, Claude can write other text first. A long search also comes back in parts (`pause_turn`), and has to be handed back exactly as it came.
- **Boxes for variables are named by what they ask for (`pl-fill-...`), not by position.** With positions, a variable added by Claude moved what was being typed into the wrong box.
- **The folder inside the zip is called "Prompt Library For Claude Chrome Extension".** That is the name on people's computers, so copying over it updates it.
- **The toolbar button opens the library even in a tab from before the install.** It reloads the tab and opens once it has loaded (`open:<tab>`).

- **The backup's Save window is never pointed at an old file without reading it first.** Chrome empties a file the moment it is picked there, before any of our code runs. So "I already have a backup" opens the file, keeps what it held (`BackupFile.keep`), and only then asks to save over it.
- **The settings page opens itself again right after a file is picked.** Only then does Chrome offer "Allow on every visit". Without that, access ends when the page closes, and the background can't save.
- **The settings page writes the first save, not the background.** When the background did, it held on to the file. Chrome then saw no reason to ask, and access ended with the page.
- **The file is read before every save.** When it was moved or deleted, Chrome would quietly make a new one, and the person would think their own file was still being updated.
- **The note about a backup that stopped never shows a time as if it worked.** `at` changes only after the file was written and read back.

## What the types of prompt rest on

Each line in `TYPES` was written from sources of the past year, read on January 2, 2027. Most of them tested developers' set-ups, not people in an ordinary chat, and nobody has measured yet whether picking a type gives better results here. Before changing a line, look for newer evidence. The strongest source for each:

| Type | What it showed | Source |
|---|---|---|
| Writing | A rule to add nothing unsupported cut invented claims by 86%, but half of the texts still had one. So it also asks for a list to check | arxiv.org/abs/2608.26171 |
| Research | Leaving out the scope or exact terms can make the final answer a lot worse. Answers made from search previews only were out of date more often than those from opened pages (6.4% against 1.3%) | arxiv.org/abs/2610.39413, arxiv.org/abs/2610.21731 |
| Coding | Asking to keep the existing code made changes smaller and a little more often right | arxiv.org/abs/2609.04061 |
| Website or design | "Make visuals look better" improved most visuals, took longer and used 15 to 40% more. Tested on one model | Anthropic's prompting guide for Opus |
| Multi-step job | Saying what may be touched raised right outcomes from 25% to 94% in one tool. Leaving out the goal did the most harm | arxiv.org/abs/2611.39420, arxiv.org/abs/2610.18090 |
| Create an agent | Builders made up missing rules unless told. One helper was the cheapest choice, and nothing beat it on both quality and cost | arxiv.org/abs/2611.40555, arxiv.org/abs/2612.04274 |
| Auto | Picking by itself did a little worse than being given the right instructions (51% against 55%). So a picked type sends only its own | "How Well Do Agentic Skills Work in the Wild", COLM 2026 |

## Known limits

- If someone picks an old backup in the normal Save window and presses Replace, that file is emptied by Chrome. We can only warn about it, next to the button.
- If Chrome shows only Allow and Don't allow, the backup runs until Settings is closed. The next time, Chrome offers "Allow on every visit" again.
- The chat about a prompt isn't kept after a refresh. Its text is.
- If two tabs have the same unfinished prompt on screen, the last one typed in wins.
- Opening a 2.0.0 library in 1.7.1, restoring a backup there and coming back converts `{{Customer name}}` a second time.
