( function ( ds ) {
	'use strict';

	// The insert buttons in the canvas bar (div, heading, paragraph, image, link; section is a
	// new part), and the markup each writes. BlockActions decides where it goes.
	// Elements come without classes and without styles: build the structure first, name the
	// rows in Structure, then Auto-BEM gives them their classes.
	class BlockInserter {
		static snippet( kind, { level = 2 } = {} ) {
			switch ( kind ) {
				case 'div':
					return [ '<!-- wp:group -->', '<div class="wp-block-group"></div>', '<!-- /wp:group -->' ].join( '\n' );

				case 'heading':
					return [
						level === 2 ? '<!-- wp:heading -->' : '<!-- wp:heading {"level":' + level + '} -->',
						'<h' + level + ' class="wp-block-heading">Heading</h' + level + '>',
						'<!-- /wp:heading -->',
					].join( '\n' );

				case 'paragraph':
					return [ '<!-- wp:paragraph -->', '<p>Paragraph text.</p>', '<!-- /wp:paragraph -->' ].join( '\n' );

				case 'image':
					return [
						'<!-- wp:image -->',
						'<figure class="wp-block-image"><img src="" alt="Describe this image"/></figure>',
						'<!-- /wp:image -->',
					].join( '\n' );

				case 'link':
					return [ '<!-- wp:paragraph {"metadata":{"name":"Link"}} -->', '<p><a href="#">Link text</a></p>', '<!-- /wp:paragraph -->' ].join( '\n' );
			}

			return '';
		}

		constructor( bar, editors, actions ) {
			bar.addEventListener( 'click', ( event ) => {
				const button = event.target.closest( '[data-insert]' );

				if ( button ) {
					editors.reveal( 'html' );
					actions.insert( button.dataset.insert );
				}
			} );
		}
	}

	ds.BlockInserter = BlockInserter;
} )( window.DeskStudio );
