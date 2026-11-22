# Building in this theme: the rules

Read this before writing any markup or styles. They apply to every part, component and template.

## 1. Tokens first. No typed values.
Open `styles/_tokens.scss` before you style anything. It is the design system: Victor makes it in Studio > Design. Use only what it defines.

- Colors: only `$color-*` (primary, accent, light, each with its seven shades). Never write a hex, `rgb()`, `hsl()`, a named color (`white`, `black`) or `#fff`. For a transparent version use `rgba($color-primary, 0.5)`, or `$overlay` over images.
- Text on a background: only the pairs listed under "Readable pairs" in the tokens. If a pair is not listed, it is too faint to read, so pick another one.
- Type: headings and body text use the text mixins (`@include text-h1`, `text-h2`, `text-body`, and any others the tokens define). Otherwise use `$text-xs`...`$text-5xl` (3xl-5xl are display sizes for heroes and big headlines), `$leading-body`/`$leading-heading` and `$font-body`/`$font-heading`. No `px`/`rem` font sizes, and no line-height numbers.
- Spacing: `$space-xs`...`$space-4xl` for gaps, padding and margins. Use `$section-space-*` above and below a section, and `$gutter`, `$content-width` and `$wide-width` for layout. No typed `px`/`rem`/`em` values. `0` and `100%` are fine.
- Corners `$radius-*`, borders `$border`/`$border-width`/`$border-color`, shadows `$shadow-s|m|l` and motion `$transition`.
- If the design needs something the tokens lack, do NOT invent a value. Say so in one line and suggest the token Victor should add in Studio > Design (or ask).
- Never edit the block between `desk-design:start` and `desk-design:end` in `_tokens.scss`, and never edit `assets/css/main.css` (Studio compiles it).

## 2. BEM, one block per part or component
- A part named `x` = `parts/x.html` + `styles/components/_x.scss` + `assets/js/components/x.js`. Its root element has class `x`, and its children are `x__element`, with variants as `x--modifier`. Use flat BEM: `x__title`, never `x__inner__title`.
- In SCSS, nest under the block with `&__element` and `&--modifier`. Do not use tag selectors or IDs. Do not style another block's classes from here.
- A reusable piece is a component (`components/x.html` + `components/x.json` + its SCSS/JS). Use it, don't copy its markup.

## 3. Markup: native Gutenberg blocks only
- Every element is a core block with its `<!-- wp:... -->` comment and a `className`. Use group, heading, paragraph, list, image, buttons and so on.
- No styling in the block: no `"style":{...}`, `backgroundColor`, `textColor`, `fontSize`, `has-*-color` classes, or `style="..."` attributes. All looks come from the BEM class in the SCSS file.

## Check before you finish
Search what you wrote for `#`, `rgb`, `px`, `rem` and `style`. Each hit must be a token or must be explained. Then say in one or two sentences what you built.
