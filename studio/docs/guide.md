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

Ctrl+Space (or Ctrl+Shift+Space) opens the list at any time; "No suggestions here" in the pane's status means the key arrived but nothing fits at the cursor. The list picks up new token names after you save colours or fonts in the Design view.

## Claude terminal

Settings > Claude starts and stops the helper that runs `claude` for the terminal on the right. You no longer need to double-click `start-helper.cmd`.

- **Start / Stop**: the helper runs in the background, with no window. It stops by itself one minute after you close Studio (no Studio page connected), or when you press Stop. Going to WP admin and back within a minute keeps it running; later, "Start automatically" (or Start) brings it back.
- **Start Claude automatically when Studio opens**: tick it once and the terminal just works when you open Studio.
- The terminal's own **Start** button does the same when Claude is off.
- **Give Claude context** with the bar under the terminal. Nothing is sent until you press Enter, so add things, then type what you want ("build this hero"):
  - **+ File**, or paste a screenshot (Ctrl+V) or drop a file on the terminal: it is saved in a temp folder and its path goes into the prompt. Claude sees images.
  - **+ Selected** (or the speech-bubble button on the selected Structure row): the element you last clicked, as its class, file and line, and its SCSS rule. Add several, then say what to do.
  - **Pin…**: a file Claude should read often, path from wp-content. Your design system is `themes/desk-theme/styles/_tokens.scss`. Click the pin to add `@file` to the prompt; right-click it to unpin. Pins are kept in this browser.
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
- **Fields tab**: pick a type, then **+** adds a field. Each card has a name, a code key (fixed after the first save), a required star, and tabs: General (type, help text, default, width in Gutenberg's fields box), Advanced (choices for a select), Validation (max length, min/max), Conditions (later). Click a card's top bar to open or close it. Press **Save fields** (it stays at the top while you scroll).
- Field types: text, long text, number, URL, email, image, select, toggle, date.
- **Filling in fields in Gutenberg**: under the post there is a box named after the type ("Car details") with every field in a grid: its name, help text, a red star if required, and the right input (a dropdown, a yes/no switch, a date picker, an image picker...). Values save with the post when you press Save. **Width** in a field's General tab sets how wide it is there (Auto: long text a full row, images half, yes/no a quarter, the rest a third).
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
- **Right:** the image you click (nothing is selected when Media opens). Its quality, original vs served weight, every size WordPress made, alt text (it saves when you leave the box), and **Used on**: which part, template, component, page, post, featured image or field shows it. **Delete** appears only when nothing uses it.
- **WebP quality** (top): 82 is balanced, 90 sharper and bigger, 60/70 smaller. New uploads use it at once. Images made at another quality show a **Re-make** button; re-making always starts from the original file, so switching from 82 to 90 and back loses nothing.
- **Delete several:** tick images (the box in a card's corner; Shift-click ticks a range, **Select all unused** ticks every unused one). The bar above the cards deletes the ticked ones. Images still used somewhere are never deleted: the bar says how many will be kept.
- **Uploading:** drop images anywhere on the Media tab, or press **+ Upload** to pick them. Each one shows as a card at once with what it is doing (Uploading 40%, Making WebP sizes…). They go one at a time; photos bigger than 2560 px are made smaller on your laptop first, so they upload faster. When all are done, the last one is selected so you can type its alt text. A failed one says why and has **Try again**.
- **Renaming:** type a new name in the image's details (**Name**) and press Enter. The file, its sizes and its original get the new name, and every template, part, page and field that uses it is updated.
- **Choosing an image for the page:** **Choose image** / **Change image** in the Selected panel (and an image property of a component copy) opens this Media view with a purple bar on top. Click an image, then **Use this image** in its details, or double-click it. **+ Upload** works here too: the new image is the one shown. **Cancel**, Esc or closing the view leaves the page as it was.
- **Removing an image:** **Remove image** in the Selected panel takes the picture out and keeps the empty image (pick another with **Choose image**). To remove the element itself, use the row's **Delete** in Structure (or the Delete key).
- **Images and deploy:** your uploads folder deploys with the theme. On the server the image address is switched to the server's own (staging included) and its smaller sizes are found from the files, so nothing to do by hand. These images do not show in the server's Media Library.

Images further down a page load only when the visitor scrolls near them (lazy loading). Images in the first section under the header load straight away.

## Design

The Design icon on the left (palette) is the site's design system: every colour, font, size, gap, width, corner and effect your styles use, as tokens (named values you use in SCSS). Every site starts with the same standard values; you change a site by changing a few numbers (a base size, a ratio), not token by token.

- **Left:** the menus Colors, Fonts, Text, Spacing, Layout, Effects (with how many tokens each has), then **Output**.
- **Middle:** the board. At the top, small boxes with the few numbers that menu's tokens are made from (typed in place; a red underline = out of range, not used; point at a box for what it does). **Ratio** boxes pick a named ratio (Minor third 1.2, Major third 1.25, Perfect fourth 1.333, Perfect fifth 1.5, Golden ratio 1.618…) for phone ▯ and desktop ▭, or **Custom…** to type one. **Reset to defaults** puts that menu's numbers back to Studio's starting values. Below, the tokens drawn: sizes are fluid, so each shows its phone and its desktop value and is drawn at the desktop size (no screen-width picker). Click anything to open it on the right.
- **Right:** **Save** at the top, then each list under its own header (name, how many, and **+** to add one: a colour, a font, a text style, or one more size, spacing or corner step at the big end). Each row shows the token, its code name, its value and how often your styles use it ("6 uses"; nothing when unused). Click a row to open it. Colours, fonts and text styles are edited there; the other tokens come from the numbers in the middle, so their rows only show what they are. The smallest step's row offers **Add a smaller step**; the smallest and biggest steps can be removed (never M).
- **Colors:** a card per colour: its base (click the square for a picker, or type #rgb / #rrggbb) and its seven shades, ultra light to ultra dark (`$color-accent-light`, `$color-accent-ultra-dark`...). Click a shade to copy its name. The **shade ladder** sets how light each shade is, the same for every colour. Then the contrast grid: each colour (and white) as text on each as background. **AA** (4.5 and up) is fine for body text, **AAA** (7 and up) even better, **Large** (3 and up) only big or bold text, a cross = hard to read. The readable pairs are also written into the token file (Output), so Claude only puts text on a background it can be read on. Only the base colours go into the block editor's colour picker.
- **Fonts:** search the catalogue (the free Google Fonts) and pick a family. Its regular weight downloads into the theme at once. Tick more weights (and italics) as you need them; each tick is one file. **Fallback** is what shows while the file loads. **Use device fonts** goes back to fonts already on the visitor's device. The files live in `themes/desk-theme/assets/fonts` and deploy with the theme: only Studio, on this laptop, talks to the catalogue (while you pick); the site itself never calls Google or any other server for fonts. Files of a font you picked and dropped without saving are deleted the next time the Design view opens with nothing unsaved.
- **Text:** sizes XS to 2XL (add 2XS or 3XL-5XL with +), from a **base size** (step M, body text) and a **ratio** (each step up multiplies by it), each for phone and desktop: by default minor third on phone, perfect fourth on desktop. Sizes grow smoothly from 390 to 1280 px wide. **Line height**: one for body text, one for headings. Use a size in SCSS as `font-size: $text-xl;`; the block editor offers the same sizes. **Text styles** mix font, size, weight, line height, letter spacing and capitals; use one as `@include text-h2;`. The standard ones are Heading 1, Heading 2 and Body, and those are also the site's defaults for every `<h1>`, `<h2>` and the page text (a part's own SCSS still wins). Add more with **+ Add style** (a lead paragraph, a label...).
- **Spacing:** six steps for gaps, padding and margins (`$space-xs` ... `$space-2xl`), from a base and a ratio, plus section spacing (`$section-space-m/l/xl`: a step times the **section ×** number) for the space above and below a section. Bars are real size at the screen width you pick. The block editor's spacing control offers the same steps.
- **Layout:** content width (`$content-width`), wide width (`$wide-width`) and side padding at the screen edges (`$gutter`). **Corners**: five radius steps from a base and a ratio, plus `$radius-full` for pills.
- **Effects:** three shadows (`$shadow-s/m/l`, a strength and a colour), one border (`$border`, also `$border-width` and `$border-color`), the overlay over images (`$overlay`, an opacity and a colour) and the speed of hovers (`$transition`).
- **Output:** the whole design system as Save writes it: one commented block in `styles/_tokens.scss`, compiled into `main.css`. **Copy** copies it. This is the file to point Claude at when it builds a part. The right side lists what Save writes, and every font-size typed by hand in your SCSS: **Use XL** swaps that value for the nearest step in every file, saved at once (save the design first; files with unsaved changes in the code panes are left alone).
- **Save** (or Ctrl+S while the view is open) writes `theme.json` (colours, fonts, text and spacing sizes), `design.json` (the numbers and the text styles) and the generated block in `styles/_tokens.scss` (your own lines there are kept), deletes font files no font uses any more, and reloads the canvas.
- Changes you have not saved stay while you close the view and come back. **Remove** takes a colour, font or style out on the next Save; if your styles still use it, Studio asks first, because those styles would stop compiling.

## Artefacts: search

The Artefacts icon (folder, bottom of the rail) shows the theme's files. The box at the top searches them.

- **File names:** the tree shrinks to the files whose name holds what you type, with their folders open. Type a `/` to match the path instead (`parts/`). Clear the box (× or Esc) and the folders you had open come back.
- **Inside the files:** from two letters on, the lines that hold the text list under the tree, file by file, with the line number. Click a line to open the file there. A file shows up to 20 lines (the number beside it counts them all).
- **Classes:** search `hero__title` (with or without the dot) and you get the element in `hero.html` and its rule in `_hero.scss`, even though the SCSS writes it as `&__title`. That is where a class is used and where it is styled, in one search.
- It searches the saved files: unsaved edits in the panes are not seen until Ctrl+S.

## Settings > Site

Switches for the site itself. They are saved in `plugins/desk-runtime/settings.json`, so they reach the live site with the next deploy.

- **Allow SVG uploads (safe SVG)**: administrators can upload SVG files. Every file is cleaned first.

## Deploy (cloud icon, bottom right)

Set it up once in **Settings > Deploy**:
- **GitHub repository:** the repository this site deploys to (owner/name). For a new site, make an empty private repository on GitHub, type it here and press **Check**: Studio connects the site folder to it (and sets up Git if the folder has none). Then connect the Hostinger site to the same repository in hPanel.
- **Staging address:** the site's address, e.g. `https://your-site.hostingersite.com`. Pasting an admin page is fine: Studio keeps only the address. Press **Check**.
- **What a deploy sends:** switches for Theme, Runtime plugin, Pages, Posts, Content hub items (on) and All uploads (off). With All uploads off, the images your theme and content use still go; only images nothing uses wait on the laptop. Anything switched off waits until you switch it on.
- **Live:** tick "Live is set up on Hostinger" only once the live site has its own Git connection (branch `live`).

Deploying:
1. Save your work. Click the cloud icon. Studio checks everything and lists what goes: theme files, and your pages and items by name.
2. Read the message (filled in for you), then **Deploy to staging**.
3. Wait for "Hostinger updated staging". Then **View staging site**. The first page you open after a deploy reads in the pages and items (it can take a second).
4. When staging is right: **Promote to live…**, type `live`, **Send to live**.
- **Go back** (Recent deploys): undoes the newest deploy with a new version and sends it to staging. Live changes only when you promote.
- Sending again updates the same pages and items; it never makes copies. An empty page with the same address on the server (About, Contact) is filled in, not doubled.
- Blog posts, comments and form entries made on the server are never touched, and nothing is deleted there. A page or item you delete here stays on the server; delete it there by hand.
- Deleted images stay on the server unless you tick "also remove deleted uploads".
- Hostinger copies a push on its own schedule, often within a few minutes. Studio keeps looking for up to 10 minutes. **Redeploy** in hPanel > Git makes it copy at once.

## Lean page output

Always on (Runtime plugin). The page visitors get carries your classes, not WordPress's: `<p class="hero__text">`, not `<p class="wp-block-paragraph hero__text">`. It covers paragraphs, headings, groups, part wrappers and the query loop (its items become plain `<li>`). Blocks whose look depends on their classes keep them: navigation, buttons, images, quotes, titles, the post list itself. WordPress's layout classes (`is-layout-*`, `wp-container-*`) stay too, because its spacing CSS uses them.

- Your part and template FILES keep WordPress's block format, `wp-block-group` included. That is WordPress's source format: its editor checks blocks against it. Only what is sent to the browser is lean.
- Don't write SCSS for `.wp-block-group`, `.wp-block-heading`, `.wp-block-paragraph` or `.wp-block-query`: those classes never reach the page.
