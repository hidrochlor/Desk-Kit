( function ( ds ) {
	'use strict';

	function el( tag, className, text ) {
		const node = document.createElement( tag );

		if ( className ) {
			node.className = className;
		}

		if ( text !== undefined ) {
			node.textContent = text;
		}

		return node;
	}

	// The Design view (rail icon "Design"): the site's design system.
	// Left: the menus (Colors, Fonts, Text) with counts.
	// Middle: the board (DesignBoard): the tokens drawn as they are now, saved or not: swatches
	//   and a contrast grid, font weights, the size ladder at a screen width you pick, the styles.
	// Right: the menu's lists (Text has two: Sizes and Styles). Each row: what it looks like, its
	//   code name, how often it is used. The clicked row opens its fields (Selected panel style).
	// One Save writes them all: theme.json, design.json (text styles) and the generated block in
	// styles/_tokens.scss. Unsaved edits are kept while the view is closed.
	class DesignView {
		// Each kind of token: its list, code name, usage key.
		static KINDS = {
			colors: { title: 'Colors', single: 'color', code: ( s ) => '$color-' + s, vars: ( s ) => '$color-' + s + '   var(--color-' + s + ')', usage: ( s ) => 'color-' + s },
			fonts: { title: 'Fonts', single: 'font', code: ( s ) => '$font-' + s, vars: ( s ) => '$font-' + s + '   var(--font-' + s + ')', usage: ( s ) => 'font-' + s },
			sizes: { title: 'Sizes', single: 'size', code: ( s ) => '$text-' + s, vars: ( s ) => '$text-' + s + '   var(--text-' + s + ')', usage: ( s ) => 'text-' + s },
			styles: { title: 'Styles', single: 'style', code: ( s ) => '@include text-' + s, vars: ( s ) => '@include text-' + s + ';', usage: ( s ) => 'mixin-' + s },
		};

		static MENUS = [
			{ id: 'colors', label: 'Colors', lists: [ 'colors' ] },
			{ id: 'fonts', label: 'Fonts', lists: [ 'fonts' ] },
			{ id: 'text', label: 'Text', lists: [ 'sizes', 'styles' ] },
		];

		// "Dark Blue" -> "dark-blue": the code name SCSS uses. Sizes may start with a digit (2xl).
		static slugify( text, list ) {
			return String( text )
				.toLowerCase()
				.replace( /[^a-z0-9]+/g, '-' )
				.replace( list === 'sizes' || list === 'styles' ? /^-+|-+$/g : /^[^a-z]+|-+$/g, '' )
				.slice( 0, 31 );
		}

		static isHex( value ) {
			return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test( value );
		}

		static hexOf( rgba ) {
			return rgba ? '#' + rgba.slice( 0, 3 ).map( ( v ) => v.toString( 16 ).padStart( 2, '0' ) ).join( '' ) + ( rgba[ 3 ] < 1 ? ' at ' + Math.round( rgba[ 3 ] * 100 ) + '%' : '' ) : '';
		}

		// view: the .ds-view section. onSaved(): after a save. onFiles(): SCSS files changed on
		// disk (a size swapped in).
		constructor( view, { themeUrl, onSaved, onFiles } ) {
			this.nav = view.querySelector( '#ds-design-nav' );
			this.side = view.querySelector( '#ds-design-side' );
			this.themeUrl = themeUrl;
			this.onSaved = onSaved;
			this.onFiles = onFiles;
			this.menu = 'colors';
			this.rows = { colors: [], fonts: [], sizes: [], styles: [] };
			this.usage = {};
			this.typed = [];
			this.selected = null; // key of the open row
			this.dirty = false;
			this.loaded = false;
			this.status = { text: '', error: false };
			this.nextKey = 1;
			this.fonts = new ds.FontFields( this, () => this.changed() );
			this.text = new ds.TextFields( this );
			this.board = new ds.DesignBoard( view.querySelector( '#ds-design-board' ), this );

			// Ctrl+S while the view is showing saves the tokens (the code panes save their own files).
			document.addEventListener( 'keydown', ( event ) => {
				if ( ( event.ctrlKey || event.metaKey ) && event.key.toLowerCase() === 's' && this.dirty && this.side.offsetParent ) {
					this.save();
				}
			} );
		}

		newKey() {
			return 'k' + this.nextKey++;
		}

		async open() {
			if ( this.dirty && this.loaded ) {
				this.render();
				return;
			}

			this.side.replaceChildren( el( 'p', 'ds-note', 'Loading…' ) );

			try {
				await this.load();
				this.render();
			} catch ( error ) {
				this.side.replaceChildren( el( 'p', 'ds-note', error.message || 'Could not load the design tokens.' ) );
			}
		}

		async load() {
			const data = await ds.Api.design();
			const keep = this.current();
			const wrap = ( list ) => ( row ) => ( { ...row, key: this.newKey(), list, saved: Boolean( row.slug ) } );

			this.rows = {
				colors: data.colors.map( wrap( 'colors' ) ),
				fonts: data.fonts.map( ( font ) => {
					const row = wrap( 'fonts' )( font );

					row.faces = row.faces || [];
					row.fallback = ds.FontFields.fallbackOf( row );
					return row;
				} ),
				sizes: ( data.sizes || [] ).map( wrap( 'sizes' ) ),
				styles: ( data.styles || [] ).map( wrap( 'styles' ) ),
			};
			this.usage = data.usage || {};
			this.typed = data.typed || [];
			this.dirty = false;
			this.loaded = true;

			// Keep the same token open (by list and code name: keys are new after a load).
			const again = keep && this.rows[ keep.list ].find( ( row ) => row.slug === keep.slug );
			this.selected = again ? again.key : null;
			this.paintFaces();
		}

		get info() {
			return DesignView.MENUS.find( ( menu ) => menu.id === this.menu );
		}

		// Every row of the menu on show.
		menuRows() {
			return this.info.lists.flatMap( ( list ) => this.rows[ list ] );
		}

		current() {
			return this.menuRows().find( ( row ) => row.key === this.selected ) || null;
		}

		// A saved row keeps its code name; a new one takes it from the Name as you type.
		// fixed: a starter row (h1, body...) keeps the code name it came with.
		slugOf( row ) {
			return row.saved || row.fixed ? row.slug : DesignView.slugify( row.name, row.list );
		}

		codeOf( row ) {
			const slug = this.slugOf( row );
			return slug ? DesignView.KINDS[ row.list ].code( slug ) : '';
		}

		usageOf( row ) {
			return this.usage[ DesignView.KINDS[ row.list ].usage( this.slugOf( row ) ) ] || null;
		}

		// Something changed: list, menu counts, board.
		changed() {
			this.dirty = true;
			this.setStatus( 'Not saved yet' );
			this.renderNav();
			this.menuRows().forEach( ( row ) => this.paintHead( row ) );
			this.paintFaces();
			this.board.render();
		}

		// ---- Drawing ----

		render() {
			this.renderNav();

			const head = el( 'header', 'ds-tokens__head' );
			const title = el( 'span', 'ds-tokens__title', this.info.label );
			const save = el( 'button', 'ds-btn ds-btn--primary', 'Save' );
			const single = this.info.lists.length === 1;

			save.type = 'button';
			save.title = 'Save the design (Ctrl+S). Writes theme.json, design.json and styles/_tokens.scss.';
			save.addEventListener( 'click', () => this.save() );
			head.append( title );

			if ( single ) {
				head.append( this.addButton( this.info.lists[ 0 ], 'ds-btn', '+ Add' ) );
			}

			head.append( save );

			this.statusEl = el( 'p', 'ds-tokens__status' );

			const parts = [ head, this.statusEl ];

			this.info.lists.forEach( ( list ) => {
				if ( ! single ) {
					const listHead = el( 'div', 'ds-tokens__listhead' );

					listHead.append( el( 'span', '', DesignView.KINDS[ list ].title ), this.addButton( list, 'ds-linkbtn', '+ Add ' + DesignView.KINDS[ list ].single ) );
					parts.push( listHead );
				}

				parts.push( this.listEl( list ) );
			} );

			if ( this.menu === 'text' ) {
				parts.push( this.text.typedList() );
			}

			parts.push( el( 'p', 'ds-note ds-tokens__help', this.help() ) );
			this.side.replaceChildren( ...parts );
			this.paintStatus();
			this.board.render();
		}

		help() {
			return {
				colors: 'Use a color in SCSS as $color-x or var(--color-x). The count is how often your styles and theme.json use it.',
				fonts: 'Use a font in SCSS as $font-x or var(--font-x). Font files are kept in the theme (assets/fonts) and deploy with it: visitors never call Google.',
				text: 'Sizes: $text-x in SCSS, and the sizes offered in the block editor. Styles: @include text-x in SCSS; styles called h1-h6 and body are also the site\'s defaults for those elements.',
			}[ this.menu ];
		}

		addButton( list, className, label ) {
			const button = el( 'button', className, label );

			button.type = 'button';
			button.title = 'Add a ' + DesignView.KINDS[ list ].single;
			button.addEventListener( 'click', () => this.add( list ) );
			return button;
		}

		listEl( list ) {
			const box = el( 'div', 'ds-tokens__list' );
			const rows = this.rows[ list ];

			rows.forEach( ( row ) => box.append( this.rowEl( row ) ) );

			if ( ! rows.length ) {
				box.append( this.emptyNote( list ) );
			}

			return box;
		}

		// An empty list: sizes and styles offer a standard set to start from.
		emptyNote( list ) {
			const box = el( 'div', 'ds-tokens__empty' );

			if ( list === 'sizes' || list === 'styles' ) {
				const start = el( 'button', 'ds-btn', list === 'sizes' ? 'Start with a standard scale' : 'Start with standard styles' );

				start.type = 'button';
				start.title = list === 'sizes' ? 'XS to 5XL, close to the sizes your styles use now. Change any of them.' : 'Heading 1-6, Body, Lead, Small, Label' + ( this.rows.sizes.length ? '.' : ', and the standard sizes they use.' );
				start.addEventListener( 'click', () => {
					if ( list === 'sizes' ) {
						this.text.starterSizes();
					} else {
						this.text.starterStyles();
					}

					this.selected = null;
					this.dirty = true;
					this.render();
					this.changed();
				} );
				box.append( el( 'p', 'ds-props__help', list === 'sizes' ? 'No sizes yet.' : 'No text styles yet.' ), start );
			} else {
				box.append( el( 'p', 'ds-props__help', 'None yet. Press + Add.' ) );
			}

			return box;
		}

		showMenu( id, key = null ) {
			if ( this.menu !== id || key ) {
				this.menu = id;
				this.selected = key;
				this.render();
			}
		}

		renderNav() {
			const head = el( 'div', 'ds-view__navhead' );

			head.append( el( 'span', '', 'Tokens' ) );

			const items = DesignView.MENUS.map( ( menu ) => {
				const item = el( 'button', 'ds-item ds-media__filter' + ( this.menu === menu.id ? ' is-active' : '' ) );
				const count = menu.lists.reduce( ( sum, list ) => sum + this.rows[ list ].length, 0 );

				item.type = 'button';
				item.append( el( 'span', '', menu.label ), el( 'span', 'ds-media__count', String( count ) ) );
				item.addEventListener( 'click', () => this.showMenu( menu.id ) );
				return item;
			} );

			this.nav.replaceChildren( head, ...items, el( 'p', 'ds-note', 'Next: spacing, layout widths, corners and shadows.' ) );
		}

		// One token: a head (look, name, code, value, uses) and, when open, its fields.
		rowEl( row ) {
			const box = el( 'div', 'ds-tok' + ( row.key === this.selected ? ' is-open' : '' ) );
			const head = el( 'button', 'ds-tok__head' );

			head.type = 'button';
			head.addEventListener( 'click', () => this.select( row.key === this.selected ? null : row.key ) );
			row.dom = { box, head };
			box.append( head );
			this.paintHead( row );

			if ( row.key === this.selected ) {
				box.append( this.fields( row ) );
			}

			return box;
		}

		paintHead( row ) {
			if ( ! row.dom ) {
				return;
			}

			const look = el( 'span', 'ds-tok__look' );
			const text = el( 'span', 'ds-tok__text' );
			const value = el( 'span', 'ds-tok__value' );
			const used = this.usageOf( row );
			const element = row.list === 'styles' && ds.TextFields.ELEMENTS.includes( this.slugOf( row ) ) ? this.slugOf( row ) : '';
			const uses = el(
				'span',
				'ds-tok__uses' + ( used || element ? '' : ' is-none' ),
				used ? used.count + ( used.count === 1 ? ' use' : ' uses' ) : element ? 'all <' + element + '>' : row.saved ? 'unused' : 'new'
			);

			if ( row.list === 'colors' ) {
				if ( DesignView.isHex( row.color ) ) {
					look.style.background = row.color;
				} else {
					look.classList.add( 'is-bad' );
				}

				value.textContent = row.color || '';
			} else if ( row.list === 'fonts' ) {
				look.classList.add( 'is-font' );
				look.textContent = 'Aa';
				look.style.fontFamily = ds.FontFields.stackOf( row );
				value.textContent = row.family ? row.faces.length + ( row.faces.length === 1 ? ' weight' : ' weights' ) : 'device';
			} else if ( row.list === 'sizes' ) {
				look.classList.add( 'is-font' );
				look.textContent = 'Aa';
				look.style.fontSize = Math.max( 9, Math.min( 22, Number( row.max ) * 0.45 ) ) + 'px';
				value.textContent = ds.TextFields.sizeLabel( row );
			} else {
				const css = ds.TextFields.styleCss( row, this );

				look.classList.add( 'is-font' );
				look.textContent = 'Aa';
				look.style.fontFamily = css.fontFamily || '';
				look.style.fontWeight = css.fontWeight || '';
				look.style.textTransform = css.textTransform || '';
				value.textContent = [ row.size ? this.nameOf( 'sizes', row.size ) : '', row.weight ].filter( Boolean ).join( ' · ' ) || '—';
			}

			uses.title = used ? 'Used in ' + used.files.join( ', ' ) : element ? 'The site\'s default for every <' + element + '>.' : row.saved ? 'Nothing uses it yet.' : 'Not saved yet.';
			text.append( el( 'span', 'ds-tok__name', row.name || 'New ' + DesignView.KINDS[ row.list ].single ), el( 'code', 'ds-tok__code', this.codeOf( row ) || 'type a name' ) );
			row.dom.head.replaceChildren( look, text, value, uses );
		}

		nameOf( list, slug ) {
			const row = this.rows[ list ].find( ( r ) => this.slugOf( r ) === slug );
			return row ? row.name || slug : slug + ' (not found)';
		}

		// fromBoard: clicked on the board, so bring its row into view on the right.
		select( key, fromBoard = false ) {
			this.selected = key;
			this.render();

			if ( fromBoard ) {
				this.current()?.dom?.box.scrollIntoView( { block: 'nearest' } );
			}
		}

		add( list ) {
			const row = { key: this.newKey(), list, name: '', slug: '', saved: false };

			if ( list === 'colors' ) {
				row.color = '#888888';
			} else if ( list === 'fonts' ) {
				Object.assign( row, { fontFamily: 'system-ui, sans-serif', family: '', id: '', faces: [], fallback: '' } );
			} else if ( list === 'sizes' ) {
				Object.assign( row, { min: 16, max: 16 } );
			} else {
				Object.assign( row, { font: '', size: '', weight: '', lineHeight: '', letterSpacing: '', uppercase: false } );
			}

			this.rows[ list ].push( row );
			this.selected = row.key;
			this.dirty = true;
			this.render();
			this.changed();
			this.side.querySelector( '.ds-tokens__namefield' )?.focus();
		}

		remove( row ) {
			const used = this.usageOf( row );
			const what = row.name || 'This ' + DesignView.KINDS[ row.list ].single;

			if ( used && ! window.confirm( what + ' is used ' + used.count + ( used.count === 1 ? ' time' : ' times' ) + ' in ' + used.files.join( ', ' ) + '.\n\nAfter Save those styles stop compiling until you change them. Remove it anyway?' ) ) {
				return;
			}

			// Text styles that use this size or font would point at nothing: they let go of it.
			const slug = this.slugOf( row );

			if ( row.list === 'sizes' || row.list === 'fonts' ) {
				const key = row.list === 'sizes' ? 'size' : 'font';

				this.rows.styles.forEach( ( style ) => {
					if ( style[ key ] === slug ) {
						style[ key ] = '';
					}
				} );
			}

			const list = this.rows[ row.list ];

			list.splice( list.indexOf( row ), 1 );
			this.selected = null;
			this.render();
			this.changed();
		}

		// ---- The open row's fields ----

		fields( row ) {
			const kind = DesignView.KINDS[ row.list ];
			const box = el( 'div', 'ds-tok__fields ds-cv' );
			const code = el( 'code', 'ds-tokens__codeline' );
			const paintCode = () => {
				const slug = this.slugOf( row );
				code.textContent = slug ? kind.vars( slug ) : 'Type a name first';
			};
			const placeholder = { colors: 'e.g. Primary', fonts: 'e.g. Heading', sizes: 'e.g. XL', styles: 'e.g. Heading 2' }[ row.list ];
			const name = this.textField( row.name, placeholder, ( value ) => {
				row.name = value;
				paintCode();
			} );

			name.classList.add( 'ds-tokens__namefield' );
			box.append( this.fieldRow( 'T', 'Name', name ) );
			box.append( this.fieldRow( '$', 'In SCSS', code, row.saved || row.fixed ? 'Fixed, so renaming never breaks your styles.' : 'Made from the name until you save; then fixed.' ) );
			paintCode();

			if ( row.list === 'colors' ) {
				box.append( this.colorField( row ) );
			} else if ( row.list === 'fonts' ) {
				box.append( this.fonts.build( row ) );
			} else if ( row.list === 'sizes' ) {
				box.append( this.text.sizeFields( row ) );
			} else {
				box.append( this.text.styleFields( row ) );
			}

			const remove = el( 'button', 'ds-linkbtn is-danger', 'Remove ' + kind.single );
			const last = ( row.list === 'colors' || row.list === 'fonts' ) && this.rows[ row.list ].length < 2;

			remove.type = 'button';
			remove.disabled = last;
			remove.title = last ? 'Keep at least one ' + kind.single + '.' : 'Takes it out on the next Save.';
			remove.addEventListener( 'click', () => this.remove( row ) );
			box.append( remove );

			return box;
		}

		// One row in the Selected panel's style: type mark, label, control, optional help.
		fieldRow( mark, label, control, help ) {
			const row = el( 'div', 'ds-cv__row' );
			const markEl = typeof mark === 'string' ? el( 'span', 'ds-cv__mark', mark ) : mark;
			const body = el( 'div', 'ds-cv__body' );

			body.append( el( 'span', 'ds-cv__label', label ), control );

			if ( help ) {
				body.append( el( 'p', 'ds-props__help', help ) );
			}

			row.append( markEl, body );
			return row;
		}

		textField( value, placeholder, onInput ) {
			const field = el( 'input' );

			field.type = 'text';
			field.value = value || '';
			field.placeholder = placeholder;
			field.spellcheck = false;
			field.addEventListener( 'input', () => {
				onInput( field.value.trim() );
				this.changed();
			} );
			return field;
		}

		colorField( row ) {
			// The mark is the color itself; clicking it opens the system color picker.
			const mark = el( 'label', 'ds-cv__mark ds-tokens__pick' );
			const picker = el( 'input' );
			const hex = this.textField( row.color, '#1a1a2e', ( value ) => {
				row.color = value;
				sync();
			} );
			const sync = () => {
				mark.style.background = DesignView.isHex( row.color ) ? row.color : '';

				// The picker only understands 6-digit hex.
				if ( /^#[0-9a-f]{6}$/i.test( row.color ) ) {
					picker.value = row.color;
				}
			};

			picker.type = 'color';
			picker.addEventListener( 'input', () => {
				row.color = picker.value;
				hex.value = picker.value;
				sync();
				this.changed();
			} );
			mark.title = 'Pick a color';
			mark.append( picker );
			sync();

			return this.fieldRow( mark, 'Color', hex, '#rgb or #rrggbb. Click the square for a picker.' );
		}

		// Fonts not saved yet: @font-face in Studio, so the board and the list show them.
		paintFaces() {
			let style = document.getElementById( 'ds-design-faces' );

			if ( ! style ) {
				style = el( 'style' );
				style.id = 'ds-design-faces';
				document.head.append( style );
			}

			style.textContent = ds.FontFields.faceCss( this.rows.fonts, this.themeUrl );
		}

		// ---- Sizes typed into the SCSS ----

		async replaceSize( item, step ) {
			const ok = window.confirm(
				'Write $text-' + step.slug + ' (' + ( step.name || step.slug ) + ', ' + ds.TextFields.sizeLabel( step ) + ') instead of font-size: ' + item.value + '?\n\n' +
					item.count + ( item.count === 1 ? ' place in ' : ' places in ' ) + item.files.join( ', ' ) + '.\nThe files are saved at once.'
			);

			if ( ! ok ) {
				return;
			}

			const unsaved = Object.keys( ds.EditorPane.drafts( ( path ) => /\.scss$/.test( path ) ) );

			try {
				const result = await ds.Api.replaceSize( item.value, step.slug, unsaved );

				this.typed = result.typed || [];
				this.usage = result.usage || this.usage;
				this.setStatus(
					( result.count ? 'Swapped ' + result.count + ( result.count === 1 ? ' size' : ' sizes' ) + ' for ' + ( step.name || step.slug ) + '.' : 'Nothing to swap.' ) +
						( result.skipped.length ? ' Left alone (unsaved in the code panes): ' + result.skipped.join( ', ' ) + '.' : '' ) +
						( result.error ? ' SCSS error: ' + result.error : '' ),
					Boolean( result.error )
				);
				this.render();
				this.onFiles();
			} catch ( error ) {
				this.setStatus( error.message || 'Could not swap it.', true );
			}
		}

		// ---- Saving ----

		collect() {
			const slug = ( row ) => this.slugOf( row );
			const name = ( row ) => ( row.name || '' ).trim();

			return {
				colors: this.rows.colors.map( ( row ) => ( { slug: slug( row ), name: name( row ), color: ( row.color || '' ).trim() } ) ),
				fonts: this.rows.fonts.map( ( row ) => ( {
					slug: slug( row ),
					name: name( row ),
					fontFamily: ds.FontFields.stackOf( row ).trim(),
					family: row.family || '',
					faces: row.family ? row.faces.map( ( face ) => ( { file: face.file } ) ) : [],
				} ) ),
				sizes: this.rows.sizes.map( ( row ) => ( { slug: slug( row ), name: name( row ), min: row.min, max: row.max } ) ),
				styles: this.rows.styles.map( ( row ) => ( {
					slug: slug( row ),
					name: name( row ),
					font: row.font || '',
					size: row.size || '',
					weight: row.weight || '',
					lineHeight: row.lineHeight || '',
					letterSpacing: row.letterSpacing || '',
					uppercase: Boolean( row.uppercase ),
				} ) ),
			};
		}

		async save() {
			if ( this.saving ) {
				return;
			}

			this.saving = true;
			this.setStatus( 'Saving…' );

			try {
				const result = await ds.Api.saveDesign( this.collect() );
				const error = result.compile && result.compile.error;

				// Reload so new rows show their code names as fixed; the same token stays open
				// (load() finds it by list and code name, and new rows' code names are now saved).
				const chosen = this.current();

				if ( chosen ) {
					chosen.slug = this.slugOf( chosen );
				}

				await this.load();
				this.render();
				this.setStatus( error ? 'Saved, but SCSS has an error: ' + error : 'Saved', Boolean( error ) );
				ds.Toast.show( error ? 'Design saved, but the SCSS has an error: ' + error : 'Design saved', error ? 'warn' : 'ok' );
				this.onSaved();
			} catch ( error ) {
				this.setStatus( error.message || 'Save failed.', true );
				ds.Toast.show( 'Design not saved: ' + ( error.message || 'save failed' ), 'bad' );
			} finally {
				this.saving = false;
			}
		}

		setStatus( text, error = false ) {
			this.status = { text, error };
			this.paintStatus();
		}

		paintStatus() {
			if ( this.statusEl ) {
				this.statusEl.textContent = this.status.text;
				this.statusEl.hidden = ! this.status.text;
				this.statusEl.classList.toggle( 'is-error', this.status.error );
				this.statusEl.classList.toggle( 'is-dirty', this.dirty && ! this.status.error );
			}
		}
	}

	ds.DesignView = DesignView;
} )( window.DeskStudio );
