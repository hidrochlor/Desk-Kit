( function ( ds ) {
	'use strict';

	// The insert buttons in the canvas bar (section, div, heading, image, link), and the markup
	// each one writes. BlockActions decides where it goes.
	// The markup is kept lean: native blocks, one element each, BEM classes named after the block
	// they sit in (inside .card: card__title), no layout extras. A new section comes with its
	// own h2 so it is a real, named section for screen readers.
	class BlockInserter {
		static snippet( kind, { base = 'block', level = 2 } = {} ) {
			const heading = ( cls, label ) => {
				const attrs = level === 2 ? { className: cls } : { level, className: cls };

				return [
					BlockInserter.marker( 'heading', attrs ),
					'<h' + level + ' class="wp-block-heading ' + cls + '">' + label + '</h' + level + '>',
					'<!-- /wp:heading -->',
				].join( '\n' );
			};

			switch ( kind ) {
				case 'section':
					return [
						BlockInserter.marker( 'group', { tagName: 'section', className: base } ),
						'<section class="wp-block-group ' + base + '">' + heading( base + '__title', 'Section title' ) + '</section>',
						'<!-- /wp:group -->',
					].join( '\n' );

				case 'div':
					return [
						BlockInserter.marker( 'group', { className: base + '__group' } ),
						'<div class="wp-block-group ' + base + '__group"></div>',
						'<!-- /wp:group -->',
					].join( '\n' );

				case 'heading':
					return heading( base + '__title', 'Heading' );

				case 'image':
					return [
						BlockInserter.marker( 'image', { className: base + '__image' } ),
						'<figure class="wp-block-image ' + base + '__image"><img src="" alt="Describe this image"/></figure>',
						'<!-- /wp:image -->',
					].join( '\n' );

				case 'link':
					return [
						BlockInserter.marker( 'paragraph', { className: base + '__link' } ),
						'<p class="' + base + '__link"><a href="#">Link text</a></p>',
						'<!-- /wp:paragraph -->',
					].join( '\n' );
			}

			return '';
		}

		static marker( name, attrs ) {
			return '<!-- wp:' + name + ' ' + JSON.stringify( attrs ) + ' -->';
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
