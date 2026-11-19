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

## Templates

The Templates icon on the left opens a board of cards, grouped by what they show:

- **Header and footer**, then **Pages** (Home, Page, Not found, and the real pages you added).
- **Blog**, then one group per post type you made in the Content hub. A pill shows whether it has an archive page; the Archive card is only there when it does.
- Click a card to see its code on the right. **Edit with Studio** opens that template in the canvas and the Structure panel.
- A dashed card is a template that does not exist yet. Click it to create it with a sensible start (an archive gets a list of posts, a single gets the title and content).
- **+ on Pages** adds a real page: About, Contact, Privacy policy or Terms and conditions. It makes the page's template and the page itself in WordPress. Anything else belongs in a post type.
- Hover a card for **rename** (pencil) and **delete** (bin). Home cannot be renamed or deleted. Archive, single, Page and Not found keep their names, because WordPress picks them by name. Deleting a template never deletes pages or posts.
