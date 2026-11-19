# Desk Studio — Guide

How to use Studio's features. For the design and phases, see `build-plan.md`.

## Styles pane: suggestions while typing

| You type | You get |
| --- | --- |
| `&` | The part's BEM elements and modifiers: `&__title`, `&--dark` |
| `.` at the start of a selector | The part's classes (not after a number like `0.`) |
| `$` | Your design tokens: `$color-primary`, `$font-heading` |
| `--` or `var(--` | `--color-primary` and the rest |
| letters | CSS properties and values (WordPress's own hints) |

Ctrl+Space (or Ctrl+Shift+Space) opens the list at any time; "No suggestions here" in the pane's status means the key arrived but nothing fits at the cursor. The list picks up new token names after you save colours or fonts in Design settings.

## Claude terminal

Settings > Claude starts and stops the helper that runs `claude` for the terminal on the right. You no longer need to double-click `start-helper.cmd`.

- **Start / Stop**: the helper runs in the background, with no window. It stops by itself one minute after you close Studio (no Studio page connected), or when you press Stop. Going to WP admin and back within a minute keeps it running; later, "Start automatically" (or Start) brings it back.
- **Start Claude automatically when Studio opens**: tick it once and the terminal just works when you open Studio.
- The terminal's own **Start** button does the same when Claude is off.
- If it will not start, the last lines of `plugins/desk-studio/helper/helper.log` show why (Settings > Claude shows them too). It needs Node.js.
