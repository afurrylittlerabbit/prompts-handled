# Why it is the way it is

Read this before removing something that looks unnecessary. Most of it was learned from a real failure.

## The product

- **One screen for each prompt.** In 1.7.1, using, editing, improving and chatting were separate screens, and moving between them lost work. There were six ways to ask Claude for help with a prompt. Don't add a second place to do the same thing.
- **A profile is one page, not a form.** Until 2.1.0 it was a form about a business. Boxes decide what someone may say, and most of what makes their way different didn't fit in one. The owner decided on a page, for any subject.
- **Claude never suggests answers in an interview,** never fills a gap with what is usual, and never praises. A suggestion puts Claude's thinking on the page, and then every prompt sounds like everyone else's. A missing line does little harm, and a wrong one goes into everything.
- **The page is kept short.** It goes along with every prompt, so a line that Claude would have followed anyway only costs money and attention.
- **Examples are checked word for word.** They teach Claude most, so one that Claude reworded is pointed out (`unlike()`).
- **Trying and judging are two requests.** The first gets exactly the text a chat would get, with no mention of a test. The second only judges. Only words that really are in the result are shown.
- **Claude gets the whole profile when it works on a prompt.** Until 2.1.0, who signs and the writing samples stayed out. A page has no boxes to leave out. The owner chose this, and people are asked to agree again.
- **No web search.** It found businesses with the same name. Claude opens only addresses the person gives, on those sites only (`allowed_domains`).
- **Nothing Claude writes is saved by itself.** These words go to real customers.
- **The profile is included by default.** In 1.7.1 it only went in if someone knew to add `{{Voice}}`. Almost nobody would.
- **No single-letter shortcuts.** Typing "review" used to run the prompt on row R. The rest of the word landed in Claude's box, and Enter sent it. Letters now always go to the search box.
- **Leaving never asks.** Unfinished prompts wait on the first screen. Unfinished profiles wait under All profiles, and on the first screen when there are no others. Only Discard asks.
- **Empty blanks stop it once.** A second press puts the prompt in with `[Name]` showing, so the gap is visible.
- **Selected words become today's answer, not the default.** If "Dana" became the starting value, the next customer's email could go out with her name in it. Answers are cleared after use for the same reason, with "Use your last answers" to bring them back.
- **Enter on "Ask Claude to write this prompt" only fills the box.** A typing mistake plus Enter used to pay for a request.

## The code

- **Enter is swallowed for half a second after a prompt goes in** (`closedBy`, `closedAt`). Otherwise a double press sends the message. It counts from when the text landed, because long prompts take time.
- **Warnings ignore a second press for 600 ms** (`warnedAt`), so a double click can't skip them.
- **`insert.js` uses the editor first, typing second.** The second way runs only if the first changed nothing, so text is never doubled. Deleting text with a divider in the box could count as Enter and send, so in that case it adds below instead.
- **The next prompt replaces the last only while that is all there is in the box.** It remembers the exact text it put in, not the box.
- **After typed words, the prompt goes below the last block,** never inside a list, quote or code block.
- **Drafts are saved every 1.5 seconds and when the page closes.** Another tab can hold a copy (`away`), and it must give way to what was saved.
- **Undo puts back only what was deleted,** so it still works after another tab has saved.
- **The profile travels beside a prompt, never inside it.** Claude gets it as its own field (`aboutProfile()`) and is told not to copy its facts into the text, because it is added above the prompt anyway and can be switched. `withoutBusiness()` also removes it from text pasted back in.
- **What Claude read on a web page is kept as its own notes (`learned`).** The page isn't there anymore in the next request, and opening it again would cost money each time.
- **The warning about another name looks only at "Business name:" lines.** A profile called "Emails" would otherwise stop half of all prompts.
- **A page Claude sends back never lands on top of typing.** If the page changed while Claude worked, the person picks.
- **Only the last piece of text in an answer counts.** Around a page it reads, Claude can write other text first. A long read also comes back in parts (`pause_turn`), and has to be handed back exactly as it came.
- **Blanks are named by what they ask for (`pl-fill-...`), not by position.** With positions, a blank added by Claude moved what was being typed into the wrong box.
- **The folder inside the zip is called "Prompt Library For Claude Chrome Extension".** That is the name on people's computers, so copying over it updates it.
- **The toolbar button opens the library even in a tab from before the install.** It reloads the tab and opens once it has loaded (`open:<tab>`).

## Known limits

- The chat about a prompt isn't kept after a refresh. Its text is.
- If two tabs have the same unfinished prompt or profile on screen, the last one typed in wins.
- Opening a 2.0.0 library in 1.7.1, restoring a backup there and coming back converts `{{Customer name}}` a second time.
- `KINDS` in `data.js` was for a menu that is gone, and nothing uses it now. The `KINDS` in `prompter.js` is a different list, and it is used.
