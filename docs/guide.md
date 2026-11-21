# Desk Studio — Guide

How to use Studio's features. For the design and phases, see `build-plan.md`.

## Live preview: the canvas follows your typing

You don't need Ctrl+S to see a change. The canvas catches up a moment after you stop typing:

| You edit | The canvas | After you stop typing |
| --- | --- | --- |
| Styles (SCSS) | swaps the CSS in place, no reload | about 0.4 s |
| HTML of a part or template | changes in place, no reload | about 0.5 s |
| Script of a part | reloads behind the scenes | about 1 s |

- **Nothing is written to your files while you type.** The canvas shows the unsaved text. The files change only on **Ctrl+S** (or the save icon), like before. The dot on the save icon still means "unsaved".
- Nothing flashes. An HTML change is patched into the page you are looking at: only what changed is touched. A script change needs a fresh page, which loads hidden behind the one on show and takes its place at the same scroll once it is ready. Saves, the reload button and switching templates work the same way.
- A SCSS mistake while typing shows in the Styles pane's status ("SCSS error: ... on line 4"). The canvas keeps the last CSS that worked until you fix it.
- Only Studio's canvas sees unsaved work. The site in a normal tab, and the live site, show the saved files.
- Unsaved work you leave behind when you close Studio is not shown the next time you open it. The editors start fresh from the files.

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
- Click a card (or the **arrow** in its corner) to open that template in the canvas and the Structure panel, even when there is nothing to show yet (no posts, archive off).
- **Header** and **Footer** cards open a panel on the right instead: their HTML, Styles and Script, and the **Menu** tab.
- A dashed card is a template that does not exist yet. Double-click it to create it with a sensible start (an archive gets a list of posts, a single gets the title and content).
- **+ next to Pages** adds a real page: About, Contact, Privacy policy or Terms and conditions. It makes `page-about.html` (and so on). Anything else belongs in a post type.
- Pages follow WordPress's own naming: `page-x.html` is used by the page at `/x/`. The Runtime plugin makes an empty page for every `page-x.html`, here and on the server after a deploy. Renaming Contact to `contact-us` makes a new `/contact-us/` page; the old page stays and does not redirect.
- **Menu**: open Header (or Footer) and pick the **Menu** tab. Add a page from the list (Home, your real pages, content type archives) or a custom link (/about/, #contact, https://...), rename it, move it up or down, tick New tab, remove it, then **Save menu**. The links are saved in the header file, so the menu deploys. An empty menu shows nothing: pages never appear on their own.
- Hover a card for **rename** (pencil) and **delete** (bin). Home cannot be renamed or deleted. Archive, single, Page and Not found keep their names, because WordPress picks them by name. Deleting a template never deletes pages or posts.

## Content hub

The Content icon on the left (database) is where you make the site's content types (post types such as Locations, Team or Menu), design their fields, and fill in their items.

- **Content tab**: the types on the left; **+** makes one (type the plural name, e.g. Locations). It gets its single template on the Templates canvas.
  - On the right: the type's items (each car, each location). **+ New** adds one; click a row (or the pencil) to edit it in the panel on the right: title, status and all of the type's fields. Copy duplicates an item as a draft; the bin moves it to WordPress's bin.
  - The page body of an item is still written in Gutenberg: "Open in Gutenberg" in the panel.
  - **Settings** shows the type itself: names, address (fixed once made), has archive (off unless you switch it on; on makes the Archive template), what the WordPress editor shows, and the admin menu icon.
- **Fields tab**: pick a type, then **+** adds a field. Each card has a name, a code key (fixed after the first save), a required star, and tabs: General (type, help text, default), Advanced (choices for a select), Validation (max length, min/max), Conditions (later). Click a card's top bar to open or close it. Press **Save fields** (it stays at the top while you scroll).
- Field types: text, long text, number, URL, email, image, select, toggle, date.
- **Using a field**: in Gutenberg, select a heading, paragraph, image or button, open Attributes in the block settings, and connect it to the field. The value is typed straight into the block.
- Everything is saved in the Runtime plugin (`plugins/desk-runtime/schema/`), so it deploys with the site. Deleting a type keeps its posts in the database.

## Components and loops

A **component** is a piece you build once and use many times, each copy with its own values. Example: Car Card.

**Make one:** Components panel (box icon) > **+** > a name. The canvas, Structure and the bottom panes now show only that component. Build it like a section: insert elements, name the rows, Auto-BEM (its outer element gets the component's name as its class), style it.

**Properties** are what each copy can change (a title, a price, an image). In the Components panel, while the component is open: **+ Property**, give it a label and a type (text, long text, link, image, number) and a default. Press **Save**. The code name under the label is fixed once saved.

**Connect an element to a property:** select the element in Structure. The Selected panel shows **Property**: pick which property its text (or link, or image) comes from. **+ New property** makes one from that element (named after its row, its current text as the default) and connects it.

**Use it:** select a place in Structure (a section: the copy goes inside, at the end; anything else: right after it), then press **+** next to the component in the Components panel. The copy is a purple row `<Car Card>`. Select it: the Selected panel shows its **Values**. Type them; empty = the default. Change the component itself and every copy follows.

**Loops:** the loop button in the canvas bar (two arrows) inserts a loop over posts. In Structure it is a purple `<loop>` row; what is inside it repeats once per post (WordPress writes a `<ul>` with one `<li>` per post). Select the loop row to set:

- **Posts of**: which post type.
- **Use the posts of this address**: on an archive template (archive-cars) keep it on, so /cars/ shows the cars WordPress picked for that address.
- **How many**, **Order**.
- **When there are none**: the text shown when there are no posts.

Put a component inside the loop (select the loop row, insert the component). Then each of its values can come from the post: **Title**, **Title, as a link**, **Link**, **Featured image** (and its alt text), **Excerpt**, **Date**, or one of the type's fields (**Field: Price**). A field the post has no value for stays empty (no default). An image with no picture is left out.

**In Gutenberg:** a page body can hold a component too: add the block **Component**, choose one, fill in its values in the block settings. Loops are made in Studio only.

**Files:** `components/{name}.html` (markup), `components/{name}.json` (title and properties), `styles/components/_{name}.scss`, `assets/js/components/{name}.js`. A name is unique across parts and components. The Runtime plugin draws them, so they work on the live site.

**HTML pane:** blocks WordPress draws itself have no HTML in the file. They show as small labels: `<Car Card />`, `↻ repeats once per post`, `when there are no posts:`, `<part: hero />`, `<post-title />`.

## Media (Content hub > Media)

Every image in the Media Library, and what it costs the page.

- **Uploads become WebP by themselves.** WordPress keeps your original file, makes a full-size WebP and its smaller sizes as WebP only. The site shows the WebP. Unless the WebP comes out bigger, which happens with flat graphics (UI screenshots, logos): then the original PNG is kept and shown, marked "kept as PNG: smaller than WebP".
- **Left:** what is left for you to check. **No alt text**, **Not used**. Every card shows the quality its image was made at (q82), highlighted when the setting is now another; its details then offer **Re-make**. **Not WebP yet** appears only for images uploaded before WebP was switched on (they also convert by themselves while you use the dashboard).
- **Middle:** totals (originals vs what the site serves, % lighter) and a card per image.
- **Right:** the selected image. Its quality, original vs served weight, every size WordPress made, alt text (it saves when you leave the box), and **Used on**: which part, template, component, page, post, featured image or field shows it. **Delete** appears only when nothing uses it.
- **WebP quality** (top): 82 is balanced, 90 sharper and bigger, 60/70 smaller. New uploads use it at once. Images made at another quality show a **Re-make** button; re-making always starts from the original file, so switching from 82 to 90 and back loses nothing.
- **Delete several:** tick images (the box in a card's corner; Shift-click ticks a range, **Select all unused** ticks every unused one). The bar above the cards deletes the ticked ones. Images still used somewhere are never deleted: the bar says how many will be kept.
- **+ Upload** opens WordPress's uploader. Alt text typed there is kept.

Images further down a page load only when the visitor scrolls near them (lazy loading). Images in the first section under the header load straight away.

## Settings > Site

Switches for the site itself. They are saved in `plugins/desk-runtime/settings.json`, so they reach the live site with the next deploy.

- **Allow SVG uploads (safe SVG)**: administrators can upload SVG files. Every file is cleaned first.

## Lean page output

Always on (Runtime plugin). The page visitors get carries your classes, not WordPress's: `<p class="hero__text">`, not `<p class="wp-block-paragraph hero__text">`. It covers paragraphs, headings, groups, part wrappers and the query loop (its items become plain `<li>`). Blocks whose look depends on their classes keep them: navigation, buttons, images, quotes, titles, the post list itself. WordPress's layout classes (`is-layout-*`, `wp-container-*`) stay too, because its spacing CSS uses them.

- Your part and template FILES keep WordPress's block format, `wp-block-group` included. That is WordPress's source format: its editor checks blocks against it. Only what is sent to the browser is lean.
- Don't write SCSS for `.wp-block-group`, `.wp-block-heading`, `.wp-block-paragraph` or `.wp-block-query`: those classes never reach the page.
