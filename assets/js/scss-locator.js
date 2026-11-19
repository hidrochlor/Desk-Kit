( function ( ds ) {
	'use strict';

	// Finds the line where a class is styled in a SCSS file, so clicking an element in the
	// Structure panel can jump to its CSS. Knows BEM nesting: .hero__title may be written as
	// &__title inside .hero { }.
	class ScssLocator {
		// Returns the 1-based line of the rule for this class, or 0 if there is none.
		static find( text, cls ) {
			const lines = text.split( '\n' );
			const direct = ScssLocator.direct( lines, cls );

			if ( direct ) {
				return direct;
			}

			// hero__title--big -> block "hero", then try "&__title--big", then "&__title".
			const match = cls.match( /^(.+?)((?:__|--).+)$/ );

			if ( ! match ) {
				return 0;
			}

			const suffixes = [ match[ 2 ] ];
			const withoutModifier = match[ 2 ].replace( /--[\w-]+$/, '' );

			if ( withoutModifier && withoutModifier !== match[ 2 ] ) {
				suffixes.push( withoutModifier );
			}

			// The block may be written more than once (e.g. .card inside .cards, and .card on
			// its own). Look inside each, least indented first.
			for ( const suffix of suffixes ) {
				for ( const blockLine of ScssLocator.matches( lines, match[ 1 ] ) ) {
					const nested = ScssLocator.nested( lines, blockLine, suffix );

					if ( nested ) {
						return nested;
					}
				}
			}

			return 0;
		}

		// The best selector line that names .cls exactly: the least indented one.
		static direct( lines, cls ) {
			return ScssLocator.matches( lines, cls )[ 0 ] || 0;
		}

		// Every selector line that names .cls exactly (not .cls-other or .cls__x), least indented first.
		static matches( lines, cls ) {
			const pattern = new RegExp( '\\.' + ScssLocator.escape( cls ) + '(?![\\w-])' );
			const found = [];

			for ( let i = 0; i < lines.length; i++ ) {
				if ( ScssLocator.isSelector( lines[ i ] ) && pattern.test( ScssLocator.code( lines[ i ] ) ) ) {
					found.push( { line: i + 1, indent: lines[ i ].match( /^\s*/ )[ 0 ].length } );
				}
			}

			return found.sort( ( a, b ) => a.indent - b.indent || a.line - b.line ).map( ( item ) => item.line );
		}

		// "&suffix" anywhere inside the braces of the block that starts on blockLine.
		static nested( lines, blockLine, suffix ) {
			const pattern = new RegExp( '&' + ScssLocator.escape( suffix ) + '(?![\\w-])' );
			let depth = 0;

			for ( let i = blockLine - 1; i < lines.length; i++ ) {
				const line = ScssLocator.code( lines[ i ] );

				if ( i > blockLine - 1 && depth > 0 && ScssLocator.isSelector( line ) && pattern.test( line ) ) {
					return i + 1;
				}

				depth += ( line.match( /{/g ) || [] ).length - ( line.match( /}/g ) || [] ).length;

				if ( i > blockLine - 1 && depth <= 0 ) {
					break;
				}
			}

			return 0;
		}

		static isSelector( line ) {
			const code = ScssLocator.code( line ).trim();
			return /\{\s*$/.test( code ) || /,\s*$/.test( code );
		}

		// The line without a // comment.
		static code( line ) {
			return line.replace( /\/\/.*$/, '' );
		}

		static escape( text ) {
			return text.replace( /[.*+?^${}()|[\]\\]/g, '\\$&' );
		}
	}

	ds.ScssLocator = ScssLocator;
} )( window.DeskStudio );
