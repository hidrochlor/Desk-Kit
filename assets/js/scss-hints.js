( function ( ds ) {
	'use strict';

	// Suggestions while typing in the Styles pane (CodeMirror's show-hint, bundled with WordPress).
	//   &    the part's BEM elements and modifiers: &__title, &--dark
	//   .    the part's classes: .hero, .hero__title
	//   $    design tokens from styles/_tokens.scss: $color-primary
	//   --   CSS custom properties from the tokens: --color-primary (inside var( too)
	//   else CSS properties and values (WordPress's own CSS hints)
	// WordPress already opens the list on letters, ":" and space; this adds & . $ and -.
	// Ctrl+Space opens it any time.
	class ScssHints {
		static TOKENS = 'themes/desk-theme/styles/_tokens.scss';

		// classes(): the open part's classes, root class first.
		constructor( { classes } ) {
			this.classes = classes;
			this.vars = [];
			this.props = [];
			this.loadTokens();
		}

		// Reads the token names. Called again after Design settings or the file change.
		async loadTokens() {
			try {
				const text = ( await ds.Api.readFile( ScssHints.TOKENS ) ).content;

				this.vars = [ ...new Set( [ ...text.matchAll( /^\s*(\$[\w-]+)\s*:/gm ) ].map( ( m ) => m[ 1 ] ) ) ];
				this.props = [ ...new Set( [ ...text.matchAll( /(--[\w-]+)\s*:/g ) ].map( ( m ) => m[ 1 ] ) ) ];
			} catch ( error ) {
				// No suggestions for tokens; everything else still works.
			}
		}

		// onEmpty(message): asked for suggestions, but there are none here (shown as the pane's status,
		// so a key press that did arrive is never silent).
		attach( cm, onEmpty = () => {} ) {
			const hint = ( editor ) => this.hint( editor );

			hint.supportsSelection = false;
			cm.setOption( 'hintOptions', { ...( cm.getOption( 'hintOptions' ) || {} ), hint, completeSingle: false } );

			// Ctrl+Space (and Ctrl+Shift+Space): caught before the editor's own key handling, by the
			// physical key, so another keymap cannot take it first.
			cm.on( 'keydown', ( editor, event ) => {
				if ( ! ( event.ctrlKey || event.metaKey ) || event.altKey || ( event.code !== 'Space' && event.key !== ' ' ) ) {
					return;
				}

				event.preventDefault();

				if ( this.hint( editor ) ) {
					editor.showHint( { hint, completeSingle: false } );
				} else {
					onEmpty( 'No suggestions here' );
				}
			} );

			// WordPress opens the list on letters; open it on the starts of our own words too.
			cm.on( 'inputRead', ( editor, change ) => {
				if ( change.origin !== '+input' || change.text.length !== 1 || change.text[ 0 ].length !== 1 ) {
					return;
				}

				const token = editor.getTokenAt( editor.getCursor() );

				if ( token.type === 'comment' || token.type === 'string' || editor.state.completionActive ) {
					return;
				}

				if ( /^[&.$-]$/.test( change.text[ 0 ] ) ) {
					editor.showHint( { hint, completeSingle: false } );
				}
			} );
		}

		hint( cm ) {
			const cursor = cm.getCursor();
			const before = cm.getLine( cursor.line ).slice( 0, cursor.ch );
			// A dot only starts a class at the start of a selector (not in "0.5").
			const match = before.match( /(&[\w-]*|\$[\w-]*|--[\w-]*)$/ ) || before.match( /(?:^|[\s,>+~(])(\.(?:[a-z][\w-]*)?)$/ );

			if ( match ) {
				const word = match[ 1 ];
				const list = this.words( word ).filter( ( item ) => item.startsWith( word ) && item !== word );

				if ( list.length ) {
					return { list, from: { line: cursor.line, ch: cursor.ch - word.length }, to: cursor };
				}

				if ( /^[&.$]/.test( word ) ) {
					return null;
				}
			}

			const css = wp.CodeMirror.hint && wp.CodeMirror.hint.css;
			const found = css ? css( cm ) : null;

			if ( found && found.list && found.list.length ) {
				return found;
			}

			// Nothing from CSS (e.g. outside any rule, or on an empty line): offer what fits here.
			// Outside a rule: the part's classes. Inside a rule, before a colon: its elements.
			const typed = before.match( /[\w-]*$/ )[ 0 ];
			const depth = ScssHints.depth( cm.getRange( { line: 0, ch: 0 }, cursor ) );
			const words = depth === 0 ? this.words( '.' ) : /:/.test( before ) ? [] : this.words( '&' );
			const list = words.filter( ( item ) => item.replace( /^[.&]/, '' ).startsWith( typed ) || item.startsWith( typed ) );

			return list.length ? { list, from: { line: cursor.line, ch: cursor.ch - typed.length }, to: cursor } : null;
		}

		// How many { } blocks the cursor is inside (comments and strings ignored roughly).
		static depth( text ) {
			const clean = text.replace( /\/\*[\s\S]*?\*\//g, '' ).replace( /\/\/[^\n]*/g, '' ).replace( /"[^"]*"|'[^']*'/g, '' );
			return ( clean.match( /\{/g ) || [] ).length - ( clean.match( /\}/g ) || [] ).length;
		}

		// Everything that could follow this first character.
		words( word ) {
			const classes = this.classes();
			const root = classes[ 0 ] || '';

			switch ( word.charAt( 0 ) ) {
				case '&':
					return root ? classes.filter( ( cls ) => cls !== root && cls.startsWith( root ) ).map( ( cls ) => '&' + cls.slice( root.length ) ) : [];
				case '.':
					return classes.map( ( cls ) => '.' + cls );
				case '$':
					return this.vars;
				default:
					return this.props;
			}
		}
	}

	ds.ScssHints = ScssHints;
} )( window.DeskStudio );
