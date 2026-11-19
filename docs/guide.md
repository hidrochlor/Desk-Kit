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
