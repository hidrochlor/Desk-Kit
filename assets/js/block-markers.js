( function ( ds ) {
	'use strict';

	// Hides WordPress's block markers (<!-- wp:paragraph --> and friends) in an HTML editor.
	// They stay in the file, because WordPress needs them; Studio writes and updates them.
	// A marker alone on its line hides the whole line. The cursor jumps over hidden markers.
	// An edit that would delete half a block (its opening marker but not its closing one) is
	// refused; deleting whole elements is done from the Structure panel.
	class BlockMarkers {
		// Edits Studio makes itself. They are always allowed.
		static ORIGIN = 'ds';
		static FREE = [ 'undo', 'redo', 'setValue', BlockMarkers.ORIGIN ];

		constructor( cm, onRefused ) {
			this.cm = cm;
			this.onRefused = onRefused;
			this.marks = [];
			this.timer = null;

			cm.on( 'beforeChange', ( _, change ) => this.guard( change ) );
			cm.on( 'changes', () => this.soon() );
			this.hide();
		}

		soon() {
			window.clearTimeout( this.timer );
			this.timer = window.setTimeout( () => this.hide(), 120 );
		}

		hide() {
			const cm = this.cm;
			const text = cm.getValue();

			cm.operation( () => {
				this.marks.forEach( ( mark ) => mark.clear() );
				this.marks = ds.BlockParser.tokens( text ).map( ( token ) => {
					const pill = BlockMarkers.pill( token );

					// A block WordPress draws itself has no HTML here: show a small label instead.
					if ( pill ) {
						const widget = document.createElement( 'span' );

						widget.className = 'ds-mpill' + ( pill.kind ? ' ds-mpill--' + pill.kind : '' );
						widget.textContent = pill.text;
						widget.title = pill.title;

						return cm.markText( cm.posFromIndex( token.start ), cm.posFromIndex( token.end ), {
							replacedWith: widget,
							atomic: true,
							inclusiveLeft: false,
							inclusiveRight: false,
							clearWhenEmpty: true,
						} );
					}

					const range = BlockMarkers.range( text, token );

					return cm.markText( cm.posFromIndex( range.from ), cm.posFromIndex( range.to ), {
						collapsed: true,
						atomic: true,
						inclusiveLeft: false,
						inclusiveRight: false,
						clearWhenEmpty: true,
					} );
				} );
			} );
		}

		// The name of a component, for its pill. Studio sets this (from the component list).
		static componentTitle = ( name ) => name;

		// { text, title, kind } for a marker shown as a label, or null for a hidden one.
		// Blocks WordPress draws itself (a component copy, a part, the loop's repeat, the post's
		// title or image) have no HTML in the file, so without a label they would be invisible.
		static pill( token ) {
			if ( token.closing ) {
				return null;
			}

			const block = token.name.replace( /^core\//, '' );
			const attrs = ds.BlockParser.attrs( token.rawAttrs );

			if ( block === 'desk/component' ) {
				return { text: '<' + BlockMarkers.componentTitle( attrs.name || '' ) + ' />', title: 'A copy of a component. Its values are in the Selected panel.', kind: 'component' };
			}

			if ( block === 'template-part' ) {
				return { text: '<part: ' + ( attrs.slug || '?' ) + ' />', title: 'A part (parts/' + attrs.slug + '.html). Click its row in Structure to edit it.', kind: 'part' };
			}

			if ( block === 'post-template' ) {
				return { text: '↻ repeats once per post (<ul>, one <li> each)', title: 'The loop\'s item: what is inside shows once for every post.', kind: 'loop' };
			}

			if ( block === 'query-no-results' ) {
				return { text: 'when there are no posts:', title: 'Shown instead of the list when the loop finds nothing.', kind: 'loop' };
			}

			if ( token.selfClosing ) {
				return { text: '<' + block + ' />', title: 'WordPress draws this block (' + token.name + ').', kind: '' };
			}

			return null;
		}

		// What to hide for a marker. Alone on its line (only spaces around it): the whole line.
		static range( text, token ) {
			const lineStart = text.lastIndexOf( '\n', token.start - 1 ) + 1;
			const lineEnd = text.indexOf( '\n', token.end );
			const before = text.slice( lineStart, token.start );
			const after = text.slice( token.end, lineEnd < 0 ? text.length : lineEnd );

			if ( before.trim() === '' && after.trim() === '' ) {
				// Take the line break after it too, or before it on the last line.
				if ( lineEnd >= 0 ) {
					return { from: lineStart, to: lineEnd + 1 };
				}

				return { from: Math.max( 0, lineStart - 1 ), to: text.length };
			}

			return { from: token.start, to: token.end };
		}

		// Refuses an edit that takes away markers without their partner.
		guard( change ) {
			if ( BlockMarkers.FREE.includes( change.origin ) ) {
				return;
			}

			const cm = this.cm;
			const removed = cm.getRange( change.from, change.to );
			const added = change.text.join( '\n' );

			if ( BlockMarkers.balanced( removed ) && BlockMarkers.balanced( added ) ) {
				return;
			}

			change.cancel();
			this.onRefused( 'That would break a block. Delete or move whole elements in the Structure panel.' );
		}

		// True when every marker in the text has its partner inside the same text.
		static balanced( text ) {
			if ( text.indexOf( 'wp:' ) < 0 ) {
				return true;
			}

			const stack = [];

			for ( const token of ds.BlockParser.tokens( text ) ) {
				if ( token.selfClosing ) {
					continue;
				}

				if ( ! token.closing ) {
					stack.push( token.name );
				} else if ( stack.pop() !== token.name ) {
					return false;
				}
			}

			return stack.length === 0;
		}
	}

	ds.BlockMarkers = BlockMarkers;
} )( window.DeskStudio );
