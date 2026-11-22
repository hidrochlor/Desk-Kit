( function ( ds ) {
	'use strict';

	// Reads and edits one block's own HTML element (the tag right after its hidden marker):
	// its tag, text, link, image and aria-label. Plain string edits on the exact source, so
	// nothing else in the file is reformatted. Used by the Selected panel.
	class ElementMarkup {
		// Tags a block's element may be switched to.
		static TAGS = {
			group: [ 'div', 'section', 'article', 'aside', 'header', 'footer', 'nav' ],
			heading: [ 'h1', 'h2', 'h3', 'h4', 'h5', 'h6' ],
		};

		// Blocks whose text is edited directly (their inner HTML).
		static TEXT_BLOCKS = [ 'heading', 'paragraph', 'list-item' ];

		// Where the element is: { start, openEnd, tag, closeStart, end } or null.
		static locate( text, node ) {
			if ( ! node || node.selfClosing ) {
				return null;
			}

			const open = text.slice( node.openEnd, node.closeStart ).match( /^\s*<([a-zA-Z][\w-]*)\b[^>]*>/ );

			if ( ! open ) {
				return null;
			}

			const tag = open[ 1 ].toLowerCase();
			const start = node.openEnd + open[ 0 ].length - open[ 0 ].trimStart().length;
			const openEnd = node.openEnd + open[ 0 ].length;
			const closeStart = text.slice( 0, node.closeStart ).toLowerCase().lastIndexOf( '</' + tag );

			if ( closeStart < openEnd ) {
				return null;
			}

			const end = text.indexOf( '>', closeStart ) + 1;
			return { start, openEnd, tag, closeStart, end };
		}

		static attr( tagText, name ) {
			const match = tagText.match( new RegExp( '\\s' + name + '\\s*=\\s*"([^"]*)"', 'i' ) );
			return match ? ElementMarkup.unescape( match[ 1 ] ) : null;
		}

		// Sets (or with null/'' removes) an attribute in an opening tag.
		static setAttr( tagText, name, value ) {
			const pattern = new RegExp( '\\s' + name + '\\s*=\\s*"[^"]*"', 'i' );
			const without = tagText.replace( pattern, '' );

			if ( value === null || value === undefined || value === '' ) {
				return without;
			}

			return without.replace( /\s*(\/?)>$/, ( _, slash ) => ' ' + name + '="' + ElementMarkup.escape( value ) + '"' + ( slash ? ' /' : '' ) + '>' );
		}

		static escape( value ) {
			return String( value ).replace( /&/g, '&amp;' ).replace( /"/g, '&quot;' ).replace( /</g, '&lt;' ).replace( />/g, '&gt;' );
		}

		static unescape( value ) {
			return String( value ).replace( /&quot;/g, '"' ).replace( /&lt;/g, '<' ).replace( /&gt;/g, '>' ).replace( /&amp;/g, '&' );
		}

		// The first <a> or <img> inside the element: { start, end, tagText, inner? }.
		static findLink( el ) {
			const open = el.match( /<a\b[^>]*>/i );

			if ( ! open ) {
				return null;
			}

			const innerStart = open.index + open[ 0 ].length;
			const close = el.toLowerCase().indexOf( '</a>', innerStart );

			return close < 0 ? null : { start: open.index, tagText: open[ 0 ], innerStart, innerEnd: close, end: close + 4 };
		}

		static findImage( el ) {
			const img = el.match( /<img\b[^>]*>/i );
			return img ? { start: img.index, end: img.index + img[ 0 ].length, tagText: img[ 0 ] } : null;
		}

		// What the Selected panel shows for a block.
		static info( text, node ) {
			if ( node && node.block === 'template-part' ) {
				return { block: 'group', tag: node.attrs.tagName || 'div', tags: ElementMarkup.TAGS.group, ariaLabel: node.attrs.ariaLabel || '', text: null, link: null, image: null };
			}

			const at = ElementMarkup.locate( text, node );

			if ( ! at ) {
				return null;
			}

			const el = text.slice( at.start, at.end );
			const openTag = text.slice( at.start, at.openEnd );
			const inner = text.slice( at.openEnd, at.closeStart );
			const link = ElementMarkup.findLink( el );
			const image = ElementMarkup.findImage( el );
			const onlyLink = link && inner.trim().toLowerCase().startsWith( '<a' ) && inner.trim().toLowerCase().endsWith( '</a>' ) && ( inner.match( /<a\b/gi ) || [] ).length === 1;
			const hasBlocks = /<!--\s+wp:/.test( inner );

			return {
				block: node.block,
				tag: at.tag,
				tags: ElementMarkup.TAGS[ node.block ] || null,
				ariaLabel: ElementMarkup.attr( openTag, 'aria-label' ) || '',
				// Text: headings, paragraphs and list items, unless they are just one link.
				text: ElementMarkup.TEXT_BLOCKS.includes( node.block ) && ! hasBlocks && ! onlyLink ? inner : null,
				link: link && ( onlyLink || node.block === 'button' )
					? {
						text: el.slice( link.innerStart, link.innerEnd ),
						href: ElementMarkup.attr( link.tagText, 'href' ) || '',
						newTab: ElementMarkup.attr( link.tagText, 'target' ) === '_blank',
					}
					: null,
				image: node.block === 'image' && image
					? { src: ElementMarkup.attr( image.tagText, 'src' ) || '', alt: ElementMarkup.attr( image.tagText, 'alt' ) || '', id: node.attrs.id || 0 }
					: null,
			};
		}

		// The text with changes made to the block's element. changes may hold:
		// tag, ariaLabel, text, link { text, href, newTab }, image { src, alt, id }.
		static apply( text, node, changes ) {
			// A template part: tag and aria-label are its attributes (Runtime prints aria-label and the anchor).
			if ( node && node.block === 'template-part' ) {
				const attrs = { ...node.attrs };

				if ( changes.tag ) {
					attrs.tagName = changes.tag;
				}

				if ( changes.ariaLabel !== undefined ) {
					if ( changes.ariaLabel.trim() ) {
						attrs.ariaLabel = changes.ariaLabel.trim();
					} else {
						delete attrs.ariaLabel;
					}
				}

				return text.slice( 0, node.start ) + ds.BlockSync.marker( node.name, attrs, node.selfClosing ) + text.slice( node.openEnd );
			}

			const at = ElementMarkup.locate( text, node );

			if ( ! at ) {
				return text;
			}

			let openTag = text.slice( at.start, at.openEnd );
			let inner = text.slice( at.openEnd, at.closeStart );
			let closeTag = text.slice( at.closeStart, at.end );

			if ( changes.text !== undefined ) {
				inner = changes.text;
			}

			if ( changes.link ) {
				const link = ElementMarkup.findLink( inner );

				if ( link ) {
					let tag = link.tagText;
					const { href, newTab, text: label } = changes.link;

					if ( href !== undefined ) {
						tag = ElementMarkup.setAttr( tag, 'href', href || '#' );
					}

					if ( newTab !== undefined ) {
						tag = ElementMarkup.setAttr( tag, 'target', newTab ? '_blank' : null );
						tag = ElementMarkup.setAttr( tag, 'rel', newTab ? 'noreferrer noopener' : null );
					}

					const body = label !== undefined ? label : inner.slice( link.innerStart, link.innerEnd );
					inner = inner.slice( 0, link.start ) + tag + body + '</a>' + inner.slice( link.end );
				}
			}

			if ( changes.image ) {
				const image = ElementMarkup.findImage( inner );

				if ( image ) {
					let tag = image.tagText;
					const { src, alt, id } = changes.image;

					if ( src !== undefined ) {
						// No image = src="" (as the insert button writes it; WordPress then draws nothing).
						tag = src ? ElementMarkup.setAttr( tag, 'src', src ) : ElementMarkup.setAttr( tag, 'src', null ).replace( /^<img\b/i, '<img src=""' );
					}

					if ( alt !== undefined ) {
						// alt is always written: alt="" is how a decorative image says so.
						tag = tag.replace( /\salt\s*=\s*"[^"]*"/i, '' ).replace( /\s*(\/?)>$/, ( _, slash ) => ' alt="' + ElementMarkup.escape( alt ) + '"' + ( slash ? '/' : '' ) + '>' );
					}

					if ( id !== undefined ) {
						// wp-image-ID lets WordPress add responsive sizes (srcset) on the page.
						const classes = ( ElementMarkup.attr( tag, 'class' ) || '' ).split( /\s+/ ).filter( ( cls ) => cls && ! /^wp-image-\d+$/.test( cls ) );

						if ( id ) {
							classes.push( 'wp-image-' + id );
						}

						tag = ElementMarkup.setAttr( tag, 'class', classes.join( ' ' ) );
					}

					inner = inner.slice( 0, image.start ) + tag + inner.slice( image.end );
				}
			}

			if ( changes.ariaLabel !== undefined ) {
				openTag = ElementMarkup.setAttr( openTag, 'aria-label', changes.ariaLabel.trim() || null );
			}

			if ( changes.tag && changes.tag !== at.tag ) {
				openTag = openTag.replace( /^<[a-zA-Z][\w-]*/, '<' + changes.tag );
				closeTag = '</' + changes.tag + '>';
			}

			let out = text.slice( 0, at.start ) + openTag + inner + closeTag + text.slice( at.end );

			// The image id also lives in the hidden marker (WordPress reads it there).
			if ( changes.image && changes.image.id !== undefined ) {
				const attrs = { ...node.attrs };

				if ( changes.image.id ) {
					attrs.id = changes.image.id;
				} else {
					delete attrs.id;
				}

				out = out.slice( 0, node.start ) + ds.BlockSync.marker( node.name, attrs, false ) + out.slice( node.openEnd );
			}

			return out;
		}
	}

	ds.ElementMarkup = ElementMarkup;
} )( window.DeskStudio );
