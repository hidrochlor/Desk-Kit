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

		attach( cm ) {
			const hint = ( editor ) => this.hint( editor );

			hint.supportsSelection = false;
			cm.setOption( 'hintOptions', { ...( cm.getOption( 'hintOptions' ) || {} ), hint, completeSingle: false } );
			cm.setOption( 'extraKeys', {
				...( cm.getOption( 'extraKeys' ) || {} ),
				'Ctrl-Space': ( editor ) => editor.showHint( { hint, completeSingle: false } ),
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
			return css ? css( cm ) : null;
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
