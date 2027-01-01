---
name: Prompts Handled
description: Your own prompts, with your business in them, one shortcut away.
colors:
  deep-teal: "#1f5566"
  on-teal: "#ffffff"
  ink: "#17262b"
  slate: "#55666c"
  paper: "#ffffff"
  mist: "#f3f5f5"
  line: "#d9e0e2"
  edge: "#86949a"
  hover: "#e8eeef"
  tint: "#eaf3f5"
  amber-answer: "#ffe3a1"
  green-change: "#d2f0dc"
  red-removed: "#fbe3df"
  brick: "#a92f1e"
  dark-teal-light: "#8ccadb"
  dark-paper: "#1d2527"
  dark-mist: "#171d1f"
  dark-ink: "#e9eff0"
typography:
  title:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "18px"
    fontWeight: 650
    lineHeight: 1.3
  body:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
  note:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  key:
    fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace"
    fontSize: "12px"
    fontWeight: 600
rounded:
  mark: "4px"
  control: "8px"
  row: "10px"
  panel: "14px"
spacing:
  tight: "8px"
  group: "15px"
  pane: "20px"
components:
  button-main:
    backgroundColor: "{colors.deep-teal}"
    textColor: "{colors.on-teal}"
    rounded: "{rounded.control}"
    padding: "6px 13px"
    height: "36px"
  button:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "6px 13px"
    height: "36px"
  answer-mark:
    backgroundColor: "{colors.amber-answer}"
    rounded: "{rounded.mark}"
    padding: "1px 3px"
  row-selected:
    backgroundColor: "{colors.hover}"
    rounded: "{rounded.row}"
---

# Design System: Prompts Handled

## Overview
A quiet panel over someone else's page. The person is in the middle of a task in Claude, so the panel stays calm, shows the prompt as a document they can read, and always offers one next step.

**Key Characteristics:** one teal accent, cool neutrals, color used only for meaning, light and dark. The panel follows the page underneath, the settings page follows the computer.

## Colors
One accent. Every other color says something about the text it sits on.

### Primary
- **Deep teal** (#1f5566; #8ccadb in dark): the next step, the current selection, focus and links.

### Neutral
- **Paper** and **mist**: where the person types, and where they read.
- **Slate**: helper text. At least 4.5:1 on both.

### Named Rules
**The Three Marks Rule.** Amber is the person's answer. Green is what Claude just changed. A dashed outline is still blank. None of them is used for anything else.

## Typography
The system face, so the panel feels native on every computer. In the panel: 18 for titles, 16 in the search box, 15 for everything read or pressed, 13 for notes, 12 for key names. The settings page reads at 16, with a 24 heading.

## Layout
Home: 216px of folders, then the list. Only the folders scroll, with a bar that always shows when there are more. All prompts, New folder and the options below them never move. A prompt: 42% for filling in or chatting, 58% for the document. Panel at most 1080 by 740. At 760px and below the folders become a wrapping row and the two halves stack.

## Elevation & Depth
Flat inside. Only things that float cast a shadow: the panel, menus, questions and messages.

## Shapes
Controls 8px, rows 10px, the panel 14px, marks 4px.

## Components
- **Main button:** filled teal, named for the next step. On a prompt it is always at the bottom right. Elsewhere it sits with what it acts on.
- **Rows:** title, then what the prompt asks for. The selected row is tinted, and Enter uses it.
- **Document:** the finished prompt as it goes into the chat. Codes are never shown outside the text editor.
- **Messages:** sit above the bottom buttons, never over them. Deleting a prompt, folder or business offers Undo. Discarding unsaved work and removing the key ask first instead.

## Do's and Don'ts
### Do:
- **Do** keep filling in, changing and using a prompt on one screen.
- **Do** say what happens in plain words: blank, business, put in chat.
### Don't:
- **Don't** show {{codes}} to someone who isn't editing the text.
- **Don't** let a single letter key run or insert a prompt.
- **Don't** put a second filled button beside the next step on a prompt.
