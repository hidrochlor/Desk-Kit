( function ( ds ) {
	'use strict';

	// The insert buttons in the canvas bar (section, div, heading, image, link).
	// Each drops a native block into the HTML pane on the line after the cursor.
	// $0 marks where the cursor goes afterwards. Nothing is saved until Ctrl+S.
	class BlockInserter {
		static BLOCKS = {
			section: [
				'<!-- wp:group {"tagName":"section","className":"section-name"} -->',
				'<section class="wp-block-group section-name">',
				'\t$0',
				'</section>',
				'<!-- /wp:group -->',
			],
			div: [
				'<!-- wp:group {"className":"block__element"} -->',
				'<div class="wp-block-group block__element">',
				'\t$0',
				'</div>',
				'<!-- /wp:group -->',
			],
			heading: [
				'<!-- wp:heading {"className":"block__title"} -->',
				'<h2 class="wp-block-heading block__title">$0Heading</h2>',
				'<!-- /wp:heading -->',
			],
			image: [
				'<!-- wp:image {"className":"block__image"} -->',
				'<figure class="wp-block-image block__image"><img src="$0" alt=""/></figure>',
				'<!-- /wp:image -->',
			],
			link: [
				'<!-- wp:paragraph {"className":"block__link"} -->',
				'<p class="block__link"><a href="$0#">Link text</a></p>',
				'<!-- /wp:paragraph -->',
			],
		};

		constructor( bar, editors ) {
			this.editors = editors;

			bar.addEventListener( 'click', ( event ) => {
				const button = event.target.closest( '[data-insert]' );

				if ( button ) {
					this.insert( button.dataset.insert );
				}
			} );
		}

		insert( kind ) {
			const pane = this.editors.pane( 'html' );

			this.editors.reveal( 'html' );

			if ( ! pane.path ) {
				pane.setStatus( 'Open a template or part first.', true );
				return;
			}

			pane.insertBlock( BlockInserter.BLOCKS[ kind ].join( '\n' ) );
		}
	}

	ds.BlockInserter = BlockInserter;
} )( window.DeskStudio );
