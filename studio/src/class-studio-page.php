<?php
/**
 * The Studio admin page: menu entry, scripts, and the page layout.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Page {

	const SLUG = 'desk-studio';
	const HOOK = 'toplevel_page_desk-studio';

	/** File extension => editor mode. */
	const MODES = array(
		'html' => 'text/html',
		'css'  => 'text/css',
		'scss' => 'text/x-scss',
		'js'   => 'application/javascript',
		'json' => 'application/json',
	);

	/** The three bottom panes: key => label. */
	const SLOTS = array(
		'html' => 'HTML',
		'scss' => 'Styles',
		'js'   => 'Script',
	);

	public function register() {
		add_action( 'admin_menu', array( $this, 'add_menu' ) );
		add_action( 'admin_enqueue_scripts', array( $this, 'enqueue' ) );
	}

	public function add_menu() {
		add_menu_page( 'Desk Studio', 'Desk Studio', 'manage_options', self::SLUG, array( $this, 'render' ), 'dashicons-editor-code', 3 );
	}

	public function enqueue( $hook ) {
		if ( self::HOOK !== $hook ) {
			return;
		}

		$editors = array();

		foreach ( self::MODES as $ext => $mime ) {
			$settings = wp_enqueue_code_editor( array( 'type' => $mime ) );

			if ( false !== $settings ) {
				$editors[ $ext ] = $settings;
			}
		}

		$config = array(
			'editors'  => $editors,
			'siteUrl'  => add_query_arg( 'desk-preview', '1', home_url( '/' ) ),
			'slots'    => array_keys( self::SLOTS ),
			// Font files in the theme (the Design view shows fonts before they are saved).
			'themeUrl' => content_url( 'themes/desk-theme/' ),
			// Studio's uploader posts to WordPress's media endpoint itself (for upload progress).
			'restUrl'   => esc_url_raw( rest_url() ),
			'restNonce' => wp_create_nonce( 'wp_rest' ),
		);

		// The Media Library, for choosing images in the Selected panel.
		wp_enqueue_media();

		wp_enqueue_style( 'desk-studio-xterm', DESK_STUDIO_URL . 'assets/vendor/xterm/xterm.css', array(), '5.5.0' );
		// Version = the file's last change, so an edited file always reaches the browser (no stale cache).
		wp_enqueue_style( 'desk-studio', DESK_STUDIO_URL . 'assets/studio.css', array( 'code-editor', 'desk-studio-xterm' ), (string) filemtime( DESK_STUDIO_DIR . 'assets/studio.css' ) );
		wp_enqueue_script( 'desk-studio-xterm', DESK_STUDIO_URL . 'assets/vendor/xterm/xterm.js', array(), '5.5.0', true );
		wp_enqueue_script( 'desk-studio-xterm-fit', DESK_STUDIO_URL . 'assets/vendor/xterm/addon-fit.js', array( 'desk-studio-xterm' ), '0.10.0', true );

		// Script files in load order. Each is one class (api.js is the exception: plain calls).
		$files = array(
			'api',
			'dots',
			'toast',
			'layout',
			'block-parser',
			'block-sync',
			'block-markers',
			'scss-locator',
			'scss-hints',
			'structure-tree',
			'file-tree',
			'new-dialog',
			'part-store',
			'template-list',
			'dropdown',
			'field-editor',
			'item-editor',
			'media-hub',
			'content-hub',
			'menu-editor',
			'editor-pane',
			'editor-panels',
			'file-view',
			'block-inserter',
			'element-markup',
			'block-actions',
			'selected-extras',
			'props-panel',
			'dom-morph',
			'canvas',
			'canvas-picker',
			'live-preview',
			'component-panel',
			'side-panels',
			'view-screens',
			'watcher',
			'design-scale',
			'font-fields',
			'text-fields',
			'design-board',
			'design-view',
			'site-settings',
			'terminal',
			'chat-context',
			'claude-settings',
			'deploy-settings',
			'deploy-panel',
			'site-setup',
			'app',
		);

		$scripts = array();
		$before  = 'wp-api-fetch';

		foreach ( $files as $file ) {
			$handle             = 'desk-studio-' . $file;
			$deps               = array( $before );
			$deps               = 'editor-pane' === $file ? array_merge( $deps, array( 'code-editor' ) ) : $deps;
			$deps               = 'terminal' === $file ? array_merge( $deps, array( 'desk-studio-xterm', 'desk-studio-xterm-fit' ) ) : $deps;
			$scripts[ $handle ] = array( $file . '.js', $deps );
			$before             = $handle;
		}

		foreach ( $scripts as $handle => $script ) {
			wp_enqueue_script( $handle, DESK_STUDIO_URL . 'assets/js/' . $script[0], $script[1], (string) filemtime( DESK_STUDIO_DIR . 'assets/js/' . $script[0] ), true );
		}

		wp_add_inline_script( 'desk-studio-api', 'window.DeskStudioConfig = ' . wp_json_encode( $config ) . ';', 'before' );
	}

	/** The code editor inside a full-screen view: file tabs and one editor. */
	private function view_editor( $empty ) {
		?>
		<div class="ds-view__editor">
			<div class="ds-view__tabs" hidden></div>
			<div class="ds-slot" data-label="File">
				<header class="ds-slot__head">
					<span class="ds-slot__name"></span>
					<span class="ds-slot__status"></span>
				</header>
				<div class="ds-slot__body"><div class="ds-slot__empty"><?php echo esc_html( $empty ); ?></div></div>
			</div>
		</div>
		<?php
	}

	/** Small line icons. Each is a 24x24 stroke drawing. */
	private function icon( $name ) {
		$paths = array(
			'box'      => '<path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
			'folder'   => '<path d="M6 14l1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
			'terminal' => '<path d="M4 17l6-5-6-5M12 19h8"/>',
			'sliders'  => '<path d="M4 6h8M18 6h2M4 12h2M12 12h8M4 18h10M20 18h0"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
			'exit'     => '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 8l-4 4 4 4M6 12h10"/>',
			'desktop'  => '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
			'tablet'   => '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M11 18h2"/>',
			'phone'    => '<rect x="8" y="3" width="8" height="18" rx="2"/>',
			'reload'   => '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
			'plus'     => '<path d="M12 5v14M5 12h14"/>',
			'close'    => '<path d="M6 6l12 12M18 6L6 18"/>',
			'tree'     => '<rect x="3" y="4" width="7" height="5" rx="1"/><rect x="14" y="10" width="7" height="4" rx="1"/><rect x="14" y="16" width="7" height="4" rx="1"/><path d="M6.5 9v9.5a1 1 0 0 0 1 1H14M6.5 12H14"/>',
			'layout'   => '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11"/>',
			'panels'   => '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 14h18"/>',
			'section'  => '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18"/>',
			'div'      => '<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3 2.5"/>',
			'heading'  => '<path d="M6 5v14M18 5v14M6 12h12"/>',
			'paragraph' => '<path d="M13 4v16M17 4v16M19 4H9.5a4.5 4.5 0 0 0 0 9H13"/>',
			'image'    => '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="M21 16l-5-5-9 8"/>',
			'link'     => '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
			'loop'     => '<path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/>',
			'save'     => '<path d="M5 3h11l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8V3M7 21v-7h10v7"/>',
			'database' => '<ellipse cx="12" cy="5.5" rx="7.5" ry="2.5"/><path d="M4.5 5.5v13c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5v-13M4.5 12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5"/>',
			'deploy'   => '<path class="ds-icon__cloud" d="M7.2 18.5a4.6 4.6 0 0 1-.7-9.15 6 6 0 0 1 11.4 1.4 3.9 3.9 0 0 1-.3 7.75z"/><path class="ds-icon__arrow" d="M12 16v-5.5M9.5 13l2.5-2.5 2.5 2.5"/>',
			'github'   => '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.4 5.4 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/>',
			'server'   => '<rect x="3" y="3.5" width="18" height="7" rx="2"/><rect x="3" y="13.5" width="18" height="7" rx="2"/><path d="M7 7h.01M7 17h.01"/>',
			'globe'    => '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
			'palette'  => '<path d="M12 3a9 9 0 0 0 0 18c1.1 0 1.8-.8 1.8-1.8 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8z"/><circle cx="7.5" cy="11.5" r="1.2"/><circle cx="10" cy="7.5" r="1.2"/><circle cx="15" cy="7.5" r="1.2"/>',
		);

		return '<svg class="ds-icon" viewBox="0 0 24 24" aria-hidden="true">' . $paths[ $name ] . '</svg>';
	}

	public function render() {
		$icons = array();

		foreach ( array( 'box', 'folder', 'terminal', 'sliders', 'exit', 'desktop', 'tablet', 'phone', 'reload', 'plus', 'close', 'panels', 'tree', 'layout', 'section', 'div', 'heading', 'paragraph', 'image', 'link', 'loop', 'save', 'deploy', 'database', 'palette', 'github', 'server', 'globe' ) as $name ) {
			$icons[ $name ] = $this->icon( $name );
		}
		?>
		<div id="desk-studio" class="ds">
			<nav class="ds-rail" aria-label="Studio">
				<div class="ds-rail__group">
					<button type="button" class="ds-rail__btn is-active" data-panel="structure" title="Structure"><?php echo $icons['tree']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
					<button type="button" class="ds-rail__btn" data-panel="components" title="Components"><?php echo $icons['box']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
					<button type="button" class="ds-rail__btn" data-view="templates" title="Templates"><?php echo $icons['layout']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
					<button type="button" class="ds-rail__btn" data-view="content" title="Content"><?php echo $icons['database']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
					<button type="button" class="ds-rail__btn" data-view="design" title="Design"><?php echo $icons['palette']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
				</div>
				<div class="ds-rail__group">
					<button type="button" class="ds-rail__btn" data-view="artefacts" title="Artefacts"><?php echo $icons['folder']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
					<button type="button" class="ds-rail__btn is-active" id="ds-toggle-editors" title="Show or hide editor panels"><?php echo $icons['panels']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
					<button type="button" class="ds-rail__btn is-active" id="ds-toggle-claude" title="Claude"><?php echo $icons['terminal']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
					<button type="button" class="ds-rail__btn" id="ds-open-settings" title="Settings"><?php echo $icons['sliders']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
					<a class="ds-rail__btn" href="<?php echo esc_url( admin_url() ); ?>" title="Exit Studio"><?php echo $icons['exit']; // phpcs:ignore WordPress.Security.EscapeOutput ?></a>
				</div>
			</nav>

			<div class="ds-pop" id="ds-editors-pop" hidden>
				<?php foreach ( self::SLOTS as $key => $label ) : ?>
					<button type="button" class="ds-pop__row is-on" data-slot-toggle="<?php echo esc_attr( $key ); ?>"><span class="ds-pop__check"></span><?php echo esc_html( $label ); ?></button>
				<?php endforeach; ?>
			</div>

			<aside class="ds-side" id="ds-side">
				<section class="ds-side__panel" data-panel="structure">
					<header class="ds-head"><span id="ds-structure-title">Structure</span></header>
					<div class="ds-scroll" id="ds-structure"></div>
					<div class="ds-split ds-split--row ds-split--props" data-split="props" title="Drag to resize"></div>
					<div class="ds-props" id="ds-props" hidden></div>
				</section>
				<section class="ds-side__panel" data-panel="components" hidden>
					<header class="ds-head"><span>Components</span><button type="button" class="ds-iconbtn" id="ds-comp-new" title="New component"><?php echo $icons['plus']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button></header>
					<div class="ds-scroll" id="ds-components"></div>
				</section>
			</aside>
			<div class="ds-split ds-split--col" data-split="side"></div>

			<main class="ds-main">
				<div class="ds-stage" id="ds-stage">
					<div class="ds-framewrap" id="ds-framewrap">
						<span class="ds-canvas-grip" data-side="left" title="Drag to resize"></span>
						<iframe class="ds-frame" id="ds-frame" title="Site preview"></iframe>
						<span class="ds-canvas-grip" data-side="right" title="Drag to resize"></span>
						<span class="ds-canvas-size" id="ds-canvas-size"></span>
					</div>
				</div>
				<div class="ds-split ds-split--row" data-split="editor"></div>
				<section class="ds-editor">
					<?php foreach ( self::SLOTS as $key => $label ) : ?>
						<div class="ds-slot" data-slot="<?php echo esc_attr( $key ); ?>" data-label="<?php echo esc_attr( $label ); ?>">
							<header class="ds-slot__head">
								<span class="ds-slot__label"><?php echo esc_html( $label ); ?></span>
								<span class="ds-slot__name"></span>
								<span class="ds-slot__status"></span>
								<button type="button" class="ds-iconbtn ds-slot__close" title="Close panel"><?php echo $icons['close']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
							</header>
							<div class="ds-slot__body"></div>
						</div>
					<?php endforeach; ?>
				</section>
				<div class="ds-canvasbar">
					<div class="ds-canvasbar__start">
						<div class="ds-seg" id="ds-viewports">
							<button type="button" class="ds-iconbtn is-active" data-width="" title="Desktop"><?php echo $icons['desktop']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
							<button type="button" class="ds-iconbtn" data-width="768" title="Tablet 768"><?php echo $icons['tablet']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
							<button type="button" class="ds-iconbtn" data-width="390" title="Phone 390"><?php echo $icons['phone']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
						</div>
					</div>
					<div class="ds-seg" id="ds-inserts">
						<?php foreach ( array( 'section', 'div', 'heading', 'paragraph', 'image', 'link', 'loop' ) as $insert ) : ?>
							<button type="button" class="ds-iconbtn" data-insert="<?php echo esc_attr( $insert ); ?>" title="Insert <?php echo esc_attr( $insert ); ?>"><?php echo $icons[ $insert ]; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
						<?php endforeach; ?>
					</div>
					<div class="ds-canvasbar__end">
						<button type="button" class="ds-iconbtn" id="ds-reload" title="Reload canvas"><?php echo $icons['reload']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
						<button type="button" class="ds-iconbtn" id="ds-save-all" title="Save all (Ctrl+S)"><?php echo $icons['save']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
						<button type="button" class="ds-iconbtn" id="ds-deploy" title="Deploy"><?php echo $icons['deploy']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
					</div>
				</div>
				<div class="ds-deploy" id="ds-deploy-panel" hidden>
					<header class="ds-deploy__head">
						<span class="ds-deploy__title">Deploy to staging</span>
						<span class="ds-deploy__pill"></span>
						<button type="button" class="ds-iconbtn ds-deploy__close" title="Close (Esc)"><?php echo $icons['close']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
					</header>
					<div class="ds-deploy__body"></div>
					<footer class="ds-deploy__foot"></footer>
				</div>
			</main>

			<div class="ds-split ds-split--col" data-split="claude"></div>
			<aside class="ds-claude" id="ds-claude">
				<header class="ds-head">
					<span>Claude</span>
					<span class="ds-head__status" id="ds-term-status"></span>
					<button type="button" class="ds-btn" id="ds-term-connect">Connect</button>
				</header>
				<div class="ds-terminal" id="ds-terminal"></div>
				<div class="ds-ctx" id="ds-ctx">
					<button type="button" class="ds-ctx__btn" data-ctx="file" title="Attach a screenshot or file (or paste / drop it on the terminal)">+ File</button>
					<button type="button" class="ds-ctx__btn" data-ctx="selected" title="Add the selected element (file, line, class) to the prompt">+ Selected</button>
					<span class="ds-ctx__pins"></span>
					<button type="button" class="ds-ctx__btn ds-ctx__btn--quiet" data-ctx="pin" title="Pin a file Claude should read often, such as your design system (path from wp-content)">Pin…</button>
					<input type="file" class="ds-ctx__input" multiple hidden>
				</div>
			</aside>

			<section class="ds-view" data-view="templates" hidden>
				<header class="ds-modal__head">
					<span>Templates</span>
					<button type="button" class="ds-iconbtn" data-view-close title="Back to canvas (Esc)"><?php echo $icons['close']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
				</header>
				<div class="ds-view__main">
					<div class="ds-board" id="ds-templates"></div>
					<?php $this->view_editor( 'Header or footer: its code and its menu.' ); ?>
				</div>
			</section>

			<section class="ds-view" data-view="content" hidden>
				<header class="ds-modal__head">
					<span>Content hub</span>
					<button type="button" class="ds-iconbtn" data-view-close title="Back to canvas (Esc)"><?php echo $icons['close']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
				</header>
				<div class="ds-view__main">
					<nav class="ds-view__nav ds-hub__nav" id="ds-hub-nav"></nav>
					<div class="ds-hub__main" id="ds-hub-main"></div>
				</div>
			</section>

			<section class="ds-view" data-view="design" hidden>
				<header class="ds-modal__head">
					<span>Design</span>
					<button type="button" class="ds-iconbtn" data-view-close title="Back to canvas (Esc)"><?php echo $icons['close']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
				</header>
				<div class="ds-view__main">
					<nav class="ds-view__nav ds-hub__nav ds-tokens__nav" id="ds-design-nav"></nav>
					<section class="ds-tokens__board ds-board" id="ds-design-board"></section>
					<aside class="ds-tokens__side" id="ds-design-side"></aside>
				</div>
			</section>

			<section class="ds-view" data-view="artefacts" hidden>
				<header class="ds-modal__head">
					<span>Artefacts</span>
					<button type="button" class="ds-iconbtn" data-view-close title="Back to canvas (Esc)"><?php echo $icons['close']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
				</header>
				<div class="ds-view__main">
					<nav class="ds-view__nav" id="ds-tree"></nav>
					<?php $this->view_editor( 'Pick a file on the left.' ); ?>
				</div>
			</section>

			<div class="ds-modal" id="ds-settings" hidden>
				<div class="ds-modal__box" role="dialog" aria-label="Settings">
					<header class="ds-modal__head">
						<span>Settings</span>
						<button type="button" class="ds-iconbtn" id="ds-close-settings" title="Close"><?php echo $icons['close']; // phpcs:ignore WordPress.Security.EscapeOutput ?></button>
					</header>
					<div class="ds-modal__main">
						<nav class="ds-modal__nav">
							<button type="button" class="is-active" data-settings-tab="site">Site</button>
							<button type="button" data-settings-tab="deploy">Deploy</button>
							<button type="button" data-settings-tab="claude">Claude</button>
						</nav>
						<section class="ds-modal__content ds-design" id="ds-claude-settings" data-settings-panel="claude" hidden>
							<div class="ds-design__body">
								<h3>Claude terminal</h3>
								<p class="ds-claude__line">Helper: <strong class="ds-claude__state">…</strong></p>
								<div class="ds-claude__buttons">
									<button type="button" class="ds-btn ds-btn--primary ds-claude__start">Start</button>
									<button type="button" class="ds-btn ds-claude__stop">Stop</button>
								</div>
								<label class="ds-props__check">
									<input type="checkbox" class="ds-claude__auto">
									Start Claude automatically when Studio opens
								</label>
								<p class="ds-design__help">The helper is a small program on this laptop that runs <code>claude</code> for the terminal on the right. Studio starts it in the background (no window) and it keeps running until you press Stop or restart the laptop. Its messages go to <code>plugins/desk-studio/helper/helper.log</code>.</p>
								<p class="ds-design__help">Needs Node.js. The first start installs the helper's files, which can take a minute.</p>
							</div>
							<footer class="ds-modal__foot">
								<span class="ds-site__status ds-claude__status"></span>
							</footer>
						</section>
						<section class="ds-modal__content ds-design ds-dset" id="ds-deploy-settings" data-settings-panel="deploy" hidden>
							<div class="ds-design__body">
								<h3>Where Studio sends your site</h3>
								<div class="ds-dset__pair">
									<div class="ds-dset__card">
										<div class="ds-dset__cardhead"><span class="ds-dset__icon"><?php echo $icons['github']; // phpcs:ignore WordPress.Security.EscapeOutput ?></span><strong>GitHub repository</strong><span class="ds-deploy__pill" data-pill="github"></span></div>
										<p class="ds-design__help">Where this site's code goes, branch <code class="ds-dset__branch">main</code>. Uses this laptop's GitHub sign-in.</p>
										<label class="ds-dset__label">Repository (owner/name or its address)</label>
										<div class="ds-dset__row"><input type="text" class="ds-dset__input ds-dset__repo" placeholder="your-account/your-site" spellcheck="false"><button type="button" class="ds-btn ds-dset__check-github">Check</button></div>
									</div>
									<div class="ds-dset__card">
										<div class="ds-dset__cardhead"><span class="ds-dset__icon"><?php echo $icons['server']; // phpcs:ignore WordPress.Security.EscapeOutput ?></span><strong>Staging on Hostinger</strong><span class="ds-deploy__pill" data-pill="staging"></span></div>
										<p class="ds-design__help">Hostinger copies <code>main</code> into this site's <code>wp-content</code>. Studio checks it arrived.</p>
										<label class="ds-dset__label">Staging address</label>
										<div class="ds-dset__row"><input type="url" class="ds-dset__input ds-dset__staging" placeholder="https://your-site.com" spellcheck="false"><button type="button" class="ds-btn ds-dset__check-staging">Check</button></div>
									</div>
								</div>
								<div class="ds-dset__card">
									<div class="ds-dset__cardhead"><span class="ds-dset__icon"><?php echo $icons['globe']; // phpcs:ignore WordPress.Security.EscapeOutput ?></span><strong>Live site</strong><span class="ds-deploy__pill" data-pill="live"></span></div>
									<p class="ds-design__help">Follows its own branch, <code>live</code>: nothing reaches it until you Promote in the Deploy panel and type <code>live</code>.</p>
									<label class="ds-props__check"><input type="checkbox" class="ds-dset__live-on"> Live is set up on Hostinger (branch <code>live</code>)</label>
									<div class="ds-dset__live-fields" hidden>
										<label class="ds-dset__label">Live address</label>
										<div class="ds-dset__row"><input type="url" class="ds-dset__input ds-dset__live" placeholder="https://your-site.com" spellcheck="false"><button type="button" class="ds-btn ds-dset__check-live">Check</button></div>
									</div>
								</div>
								<h3>What a deploy sends</h3>
								<div class="ds-dset__sends">
									<label><span><strong>Theme</strong> templates, parts, components, styles (compiled CSS), fonts</span><input type="checkbox" data-send="theme"></label>
									<label><span><strong>Runtime plugin</strong> post types, fields, site settings</span><input type="checkbox" data-send="runtime"></label>
									<label><span><strong>Pages</strong> their text, as written here</span><input type="checkbox" data-send="pages"></label>
									<label><span><strong>Posts</strong> blog posts written here</span><input type="checkbox" data-send="posts"></label>
									<label><span><strong>Content hub items</strong> cars, properties… with their fields</span><input type="checkbox" data-send="items"></label>
									<label><span><strong>All uploads</strong> every image file added here. Off: only the images your theme and content use go</span><input type="checkbox" data-send="uploads"></label>
									<div><span>Studio plugin</span><span class="ds-deploy__pill">never sent</span></div>
								</div>
								<p class="ds-design__help">Pages, posts and items travel as files in <code>desk-content/</code>; Runtime on the server reads them in after the deploy. Only what was made here is updated there: blog posts, comments and form entries made on the server are never touched, and nothing is deleted. Something switched off waits here until you switch it on.</p>
								<details class="ds-dset__help">
									<summary>Set up Hostinger once</summary>
									<ol>
										<li>hPanel &gt; Advanced &gt; Git: add this repository, branch <code>main</code>, folder of the staging site's <code>wp-content</code>. Turn on auto deployment (it gives a webhook address to add in GitHub &gt; Settings &gt; Webhooks).</li>
										<li>In the staging site's WordPress, activate the Desk theme and the Desk Runtime plugin once.</li>
										<li>Live, when the time comes: back up the live site, then a second Git connection with branch <code>live</code> and the live site's <code>wp-content</code> folder, with its own webhook.</li>
										<li>Come back here, enter the address and press Check. After the first deploy it shows Connected.</li>
									</ol>
									<p class="ds-design__help">Studio never signs in to Hostinger. It only pushes to GitHub.</p>
								</details>
							</div>
							<footer class="ds-modal__foot">
								<span class="ds-site__status ds-dset__status"></span>
								<span class="ds-dset__where">Saved in this laptop's Studio settings, not in the repo.</span>
								<button type="button" class="ds-btn ds-btn--ghost ds-dset__setup">Set up this site</button>
								<button type="button" class="ds-btn ds-btn--primary ds-dset__save">Save</button>
							</footer>
						</section>
						<section class="ds-modal__content ds-design" id="ds-site" data-settings-panel="site" hidden>
							<div class="ds-design__body">
								<h3>Runtime plugin</h3>
								<div class="ds-runtime">
									<span class="ds-runtime__versions">This site <strong class="ds-runtime__site">…</strong> · kit <strong class="ds-runtime__kit">…</strong></span>
									<button type="button" class="ds-btn ds-runtime__update" hidden>Update from kit</button>
								</div>
								<p class="ds-design__help ds-runtime__note"></p>
								<p class="ds-design__help">The runtime is edited in desk-kit only. Update copies it here (your content types and switches stay) and makes one commit; the next deploy sends it.</p>
								<h3>Uploads</h3>
								<label class="ds-props__check">
									<input type="checkbox" class="ds-site__svg">
									Allow SVG uploads (safe SVG)
								</label>
								<p class="ds-design__help">Only administrators can upload SVG files. Every file is cleaned before WordPress saves it: scripts, event handlers and links to other sites are removed, and files with DOCTYPE or ENTITY tricks are refused.</p>
								<p class="ds-design__help">Saved in <code>plugins/desk-runtime/settings.json</code>, so it reaches the live site with the next deploy.</p>
							</div>
							<footer class="ds-modal__foot">
								<span class="ds-site__status"></span>
								<button type="button" class="ds-btn ds-btn--primary ds-site__save">Save</button>
							</footer>
						</section>
					</div>
				</div>
			</div>
		</div>
		<?php
	}
}
