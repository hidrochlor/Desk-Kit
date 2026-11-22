# desk-kit

The tools behind every Desk site. Lives at `C:\dev\desk-kit` on the laptop. Never deployed.

| Folder | What | How a site gets it |
|---|---|---|
| `studio/` | Desk Studio, the visual studio in WP admin | junction: `wp-content/plugins/desk-studio` -> `studio/` |
| `runtime/` | desk-runtime, the plugin the site runs on | a copy in `wp-content/plugins/desk-runtime`, version in `desk-runtime.php` |
| `theme-starter/` | blank Desk theme (header, footer, empty home) | a copy in `wp-content/themes/desk-theme`, then it belongs to the site |

Edit the runtime here, never in a site's copy. Project notes for Claude Code: `studio/CLAUDE.md`.

## New site

Once per laptop: `npm link` in `C:\dev\desk-kit` (makes the `desk` command).
Per site: create it in Local > right-click > Open site shell > `desk new` > open Studio.
