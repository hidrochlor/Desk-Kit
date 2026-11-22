( function ( ds ) {
	'use strict';

	// The Selected panel under Structure: what makes the selected element meaningful and
	// accessible, without touching code. Tag (div -> section/article/nav..., heading level),
	// text, link (text, address, new tab), image (Media Library, alt text) and aria-label.
	// Each field applies when you leave it (or press Enter; Ctrl+Enter in the text box), and the
	// file saves at once, like every Structure action.
	class PropsPanel {
		static TAG_HELP = {
			section: 'A part of the page with its own heading.',
			article: 'Stands on its own: a post, a card, a testimonial.',
			aside: 'Related, but not the main content.',
			nav: 'A group of links that moves around the site.',
			header: 'The intro of the section or page.',
			footer: 'The end of the section or page.',
			div: 'No meaning, only for layout.',
		};

		// onChange(changes), chooseImage() -> Promise<{ id, url, alt } | null>
		constructor( el, { onChange, chooseImage } ) {
			this.el = el;
			this.onChange = onChange;
			this.chooseImage = chooseImage;
		}

		clear() {
			this.el.hidden = true;
			this.el.replaceChildren();
		}

		// entry: the Structure row; info: ElementMarkup.info(), or null.
		// sections: extra groups first, [ { title, node } ] (a component copy's values, a loop's
		// settings, which property an element shows).
		show( entry, info, sections = [] ) {
			this.el.hidden = false;
			this.el.replaceChildren( this.head( entry ) );

			sections.forEach( ( section ) => {
				this.el.append( Object.assign( document.createElement( 'div' ), { className: 'ds-props__section', textContent: section.title } ), section.node );
			} );

			if ( ! info ) {
				if ( ! sections.length ) {
					this.el.append( this.note( 'Nothing to set here: this element has no HTML of its own.' ) );
				}

				return;
			}

			if ( info.tags ) {
				this.el.append( this.tagField( info ) );
			}

			if ( info.text !== null ) {
				this.el.append( this.textField( info.text ) );
			}

			if ( info.link ) {
				this.el.append( ...this.linkFields( info.link ) );
			}

			if ( info.image ) {
				this.el.append( ...this.imageFields( info.image ) );
			}

			this.el.append( this.ariaField( info ) );
		}

		// ---- Fields ----

		head( entry ) {
			const head = document.createElement( 'div' );
			const title = document.createElement( 'span' );
			const cls = document.createElement( 'span' );

			head.className = 'ds-props__head';
			title.textContent = 'Selected: <' + entry.tag + '> ' + ( entry.title || '' );
			cls.className = 'ds-props__cls';
			cls.textContent = entry.isComponent ? 'component' : entry.isLoop ? 'loop' : entry.cls ? '.' + entry.cls : 'no class';
			head.append( title, cls );
			return head;
		}

		// The tag, picked from Studio's dropdown (div/section/article/... or h1-h6).
		tagField( info ) {
			const dropdown = new ds.Dropdown( {
				className: 'ds-props__dd',
				options: info.tags.map( ( tag ) => ( { value: tag, label: '<' + tag + '>' } ) ),
				value: info.tag,
				onChange: ( tag ) => this.onChange( { tag } ),
			} );

			dropdown.el.setAttribute( 'aria-label', 'Tag' );

			const help = PropsPanel.TAG_HELP[ info.tag ] || ( info.block === 'heading' ? 'Keep the order: h1 once per page, then h2, h3 below it.' : '' );
			return this.field( 'Tag', dropdown.el, help, true );
		}

		textField( value ) {
			const area = document.createElement( 'textarea' );

			area.rows = 3;
			area.value = value;
			area.spellcheck = true;
			this.commit( area, () => ( { text: area.value } ), value );
			area.addEventListener( 'keydown', ( event ) => {
				if ( event.key === 'Enter' && ( event.ctrlKey || event.metaKey ) ) {
					event.preventDefault();
					area.blur();
				}
			} );

			return this.field( 'Text', area, 'Inline tags like <strong> and <a> are fine.' );
		}

		linkFields( link ) {
			const text = this.input( link.text );
			const href = this.input( link.href, 'https://… or /page/ or #id' );
			const tab = document.createElement( 'input' );
			const tabLabel = document.createElement( 'label' );

			this.commit( text, () => ( { link: { text: text.value } } ), link.text );
			this.commit( href, () => ( { link: { href: href.value.trim() } } ), link.href );
			tab.type = 'checkbox';
			tab.checked = link.newTab;
			tab.addEventListener( 'change', () => this.onChange( { link: { newTab: tab.checked } } ) );
			tabLabel.className = 'ds-props__check';
			tabLabel.append( tab, ' Open in a new tab' );

			return [
				this.field( 'Link text', text, 'Say where it goes ("See our services"), not "Click here".' ),
				this.field( 'Address', href ),
				tabLabel,
			];
		}

		imageFields( image ) {
			const preview = document.createElement( 'div' );
			const pick = document.createElement( 'button' );
			const alt = this.input( image.alt, 'What the image shows' );

			preview.className = 'ds-props__image';

			if ( image.src ) {
				const img = document.createElement( 'img' );
				img.src = image.src;
				img.alt = '';
				preview.append( img );
			} else {
				preview.textContent = 'No image yet';
			}

			pick.type = 'button';
			pick.className = 'ds-btn';
			pick.textContent = image.src ? 'Change image' : 'Choose image';
			pick.addEventListener( 'click', async () => {
				const chosen = await this.chooseImage();

				if ( chosen ) {
					const changes = { image: { src: chosen.url, id: chosen.id } };

					// Keep a written alt text; else take the one from the Media Library.
					if ( ! image.alt || image.alt === 'Describe this image' ) {
						changes.image.alt = chosen.alt || '';
					}

					this.onChange( changes );
				}
			} );

			// Remove: the picture goes, the block stays (empty, ready for another). The row's Delete
			// removes the whole element.
			const buttons = document.createElement( 'div' );

			buttons.className = 'ds-props__imagebtns';
			buttons.append( pick );

			if ( image.src ) {
				const remove = document.createElement( 'button' );

				remove.type = 'button';
				remove.className = 'ds-btn';
				remove.textContent = 'Remove image';
				remove.addEventListener( 'click', () => this.onChange( { image: { src: '', id: 0 } } ) );
				buttons.append( remove );
			}

			this.commit( alt, () => ( { image: { alt: alt.value.trim() } } ), image.alt );

			return [ preview, buttons, this.field( 'Alt text', alt, 'Describe what matters in the image. Leave empty only if it is decoration.' ) ];
		}

		ariaField( info ) {
			const input = this.input( info.ariaLabel, info.tag === 'nav' ? 'e.g. Main menu' : '' );
			let help = 'Only when the element has no visible name.';

			if ( info.tag === 'section' ) {
				help = 'A section is named by its heading. Add a label only when it has none.';
			} else if ( info.tag === 'nav' ) {
				help = 'Tells screen readers which menu this is.';
			}

			this.commit( input, () => ( { ariaLabel: input.value } ), info.ariaLabel );
			return this.field( 'Label for screen readers (aria-label)', input, help );
		}

		// ---- Helpers ----

		input( value, placeholder = '' ) {
			const input = document.createElement( 'input' );

			input.type = 'text';
			input.value = value || '';
			input.placeholder = placeholder;
			input.spellcheck = false;
			input.addEventListener( 'keydown', ( event ) => {
				if ( event.key === 'Enter' ) {
					event.preventDefault();
					input.blur();
				}
			} );
			return input;
		}

		// Applies when the field is left with a new value.
		commit( control, changes, original ) {
			control.addEventListener( 'change', () => {
				if ( control.value !== original ) {
					this.onChange( changes() );
				}
			} );
		}

		// group: the control is a set of buttons, so it must not sit inside a <label>
		// (a click anywhere on a label would press its first button).
		field( label, control, help = '', group = false ) {
			const wrap = document.createElement( group ? 'div' : 'label' );
			const name = document.createElement( 'span' );

			wrap.className = 'ds-props__field';
			name.className = 'ds-props__label';
			name.textContent = label;
			wrap.append( name, control );

			if ( help ) {
				const note = document.createElement( 'span' );
				note.className = 'ds-props__help';
				note.textContent = help;
				wrap.append( note );
			}

			return wrap;
		}

		note( text ) {
			const note = document.createElement( 'p' );
			note.className = 'ds-props__help';
			note.textContent = text;
			return note;
		}
	}

	ds.PropsPanel = PropsPanel;
} )( window.DeskStudio );
