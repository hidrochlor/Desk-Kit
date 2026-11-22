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
	// Left: the menus (Colors, Fonts, Text, Spacing, Layout, Effects; then Output) with counts.
	// Middle: the board (DesignBoard): the scale's knobs (base sizes, ratios...) and every token
	//   drawn at real size, saved or not.
	// Right: the menu's token list. Each row: what it looks like, its code name, its value, how
	//   often it is used; the clicked row opens its fields (Selected panel style). Colors, fonts
	//   and text styles are edited there; sizes, spacing, layout and effects come from the scale
	//   (change the numbers in the middle), so their rows only show what they are.
	// One Save writes them all: theme.json, design.json (the scale, text styles) and the generated
	// block in styles/_tokens.scss. Unsaved edits are kept while the view is closed.
	class DesignView {
		// Lists you edit row by row: their code name and usage key. The others (made from the scale)
		// have a token per row ('space-m') instead.
		static KINDS = {
			colors: { title: 'Colors', single: 'color', code: ( s ) => '$color-' + s, vars: ( s ) => '$color-' + s + '   var(--color-' + s + ')', usage: ( s ) => 'color-' + s },
			fonts: { title: 'Fonts', single: 'font', code: ( s ) => '$font-' + s, vars: ( s ) => '$font-' + s + '   var(--font-' + s + ')', usage: ( s ) => 'font-' + s },
			styles: { title: 'Styles', single: 'style', code: ( s ) => '@include text-' + s, vars: ( s ) => '@include text-' + s + ';', usage: ( s ) => 'mixin-' + s },
			sizes: { title: 'Sizes', single: 'size', group: 'text' },
			space: { title: 'Spacing', single: 'step', group: 'space' },
			layout: { title: 'Widths', single: 'token' },
			corners: { title: 'Corners', single: 'corner size', group: 'radius' },
			effects: { title: 'Effects', single: 'token' },
		};

		static PLUS = '<svg class="ds-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

		static MENUS = [
			{ id: 'colors', label: 'Colors', lists: [ 'colors' ] },
			{ id: 'fonts', label: 'Fonts', lists: [ 'fonts' ] },
			{ id: 'text', label: 'Text', lists: [ 'sizes', 'styles' ] },
			{ id: 'spacing', label: 'Spacing', lists: [ 'space' ] },
			{ id: 'layout', label: 'Layout', lists: [ 'layout', 'corners' ] },
			{ id: 'effects', label: 'Effects', lists: [ 'effects' ] },
			{ id: 'output', label: 'Output', lists: [] },
		];

		static EDITABLE = [ 'colors', 'fonts', 'styles' ];

		// Lists with a + in their header: the editable ones, and the scales' steps (a step more).
		static ADDABLE = [ 'colors', 'fonts', 'sizes', 'styles', 'space', 'corners' ];

		// "Dark Blue" -> "dark-blue": the code name SCSS uses. Styles may start with a digit.
		static slugify( text, list ) {
			return String( text )
				.toLowerCase()
				.replace( /[^a-z0-9]+/g, '-' )
				.replace( list === 'styles' ? /^-+|-+$/g : /^[^a-z]+|-+$/g, '' )
				.slice( 0, 31 );
		}

		static isHex( value ) {
			return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test( value );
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
			this.rows = { colors: [], fonts: [], styles: [], sizes: [], space: [], layout: [], corners: [], effects: [] };
			this.scale = null;
			this.defaults = null;
			this.usage = {};
			this.typed = [];
			this.selected = null; // key of the open row
			this.dirty = false;
			this.saved = false; // the design was saved at least once (design.json has a scale)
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

		// Only called with nothing unsaved, so the server may also delete font files no saved font
		// uses (a font picked and dropped again without a save leaves its files behind).
		async load() {
			const data = await ds.Api.design( true );
			const keep = this.current();
			const wrap = ( list ) => ( row ) => ( { ...row, key: this.newKey(), list, saved: Boolean( row.slug ) } );

			this.rows.colors = data.colors.map( wrap( 'colors' ) );
			this.rows.fonts = data.fonts.map( ( font ) => {
				const row = wrap( 'fonts' )( font );

				row.faces = row.faces || [];
				row.fallback = ds.FontFields.fallbackOf( row );
				return row;
			} );
			this.rows.styles = ( data.styles || [] ).map( ( style ) => ( { ...wrap( 'styles' )( style ), saved: ! data.fresh, fixed: true } ) );
			this.scale = data.scale;
			this.defaults = data.defaults;
			this.usage = data.usage || {};
			this.typed = data.typed || [];
			this.saved = ! data.fresh;
			this.dirty = Boolean( data.fresh );
			this.loaded = true;
			this.derive();

			// Keep the same token open (by list and code name: keys are new after a load).
			const again = keep && this.rows[ keep.list ].find( ( row ) => this.slugOf( row ) === this.slugOf( keep ) );
			this.selected = again ? again.key : null;
			this.status = data.fresh ? { text: 'The standard design system, not saved yet. Save to use it on the site.', error: false } : { text: '', error: false };
			this.paintFaces();
		}

		// The lists made from the scale. Keys stay the same, so an open row stays open.
		derive() {
			const S = ds.DesignScale;
			const sc = this.scale;
			const made = ( list, row ) => ( { ...row, list, key: list + ':' + row.token, derived: true, saved: true } );
			const color = ( ref ) => this.colorHex( ref );
			const fx = sc.effects;

			this.rows.sizes = S.textSizes( sc ).map( ( s ) => made( 'sizes', { ...s, token: 'text-' + s.slug, css: S.fluid( s.min, s.max ) } ) );
			this.rows.space = S.space( sc ).map( ( s ) => made( 'space', { ...s, css: S.fluid( s.min, s.max ) } ) );
			this.rows.layout = [
				made( 'layout', { token: 'content-width', name: 'Content width', look: 'width', px: sc.layout.content, css: sc.layout.content + 'px', help: 'The widest text and cards get: max-width: $content-width.' } ),
				made( 'layout', { token: 'wide-width', name: 'Wide width', look: 'width', px: sc.layout.wide, css: sc.layout.wide + 'px', help: 'For wider blocks: big images, galleries.' } ),
				made( 'layout', { token: 'gutter', name: 'Side padding', look: 'gutter', min: sc.layout.gutter[ 0 ], max: sc.layout.gutter[ 1 ], css: S.fluid( sc.layout.gutter[ 0 ], sc.layout.gutter[ 1 ] ), help: 'Space at the left and right of the page, so text never touches the screen edge.' } ),
			];
			this.rows.corners = [
				...S.radii( sc ).map( ( r ) => made( 'corners', { token: 'radius-' + r.slug, slug: r.slug, e: r.e, name: 'Corner ' + r.slug.toUpperCase(), look: 'radius', px: r.px, css: S.num( r.px, 1 ) + 'px' } ) ),
				made( 'corners', { token: 'radius-full', name: 'Corner full', look: 'radius', px: 999, css: '999px', help: 'Pills and circles.' } ),
			];
			this.rows.effects = [
				made( 'effects', { token: 'border', name: 'Border', look: 'border', css: S.num( fx.border, 1 ) + 'px solid ' + color( fx.borderColor ), help: 'Also $border-width and $border-color on their own.' } ),
				...S.SHADOWS.map( ( [ slug, geometry, factor ] ) => made( 'effects', { token: 'shadow-' + slug, name: 'Shadow ' + slug.toUpperCase(), look: 'shadow', css: geometry + ' ' + S.rgba( color( fx.shadowColor ), ( fx.shadow / 100 ) * factor ) } ) ),
				made( 'effects', { token: 'overlay', name: 'Overlay', look: 'overlay', css: S.rgba( color( fx.overlayColor ), fx.overlay / 100 ), help: 'A dark layer over an image, so text on it can be read.' } ),
				made( 'effects', { token: 'transition', name: 'Transition', look: 'speed', css: S.num( fx.speed ) + 'ms ease', help: 'e.g. transition: color $transition;' } ),
			];
		}

		// "primary" or "primary-ultra-light" -> its hex now (unsaved colors too).
		colorHex( ref ) {
			for ( const row of this.rows.colors ) {
				const slug = this.slugOf( row );

				if ( ref === slug ) {
					return row.color;
				}

				const at = ds.DesignScale.SHADES.findIndex( ( shade ) => ref === slug + '-' + shade );

				if ( at >= 0 ) {
					const shades = ds.DesignScale.shades( row.color, this.scale.shades );
					return shades ? shades[ at ] : '';
				}
			}

			return '';
		}

		// Every color and shade, for a color dropdown: [{value, label}].
		colorOptions( withShades = true ) {
			return this.rows.colors.flatMap( ( row ) => {
				const slug = this.slugOf( row );
				const name = row.name || slug;

				return [ { value: slug, label: name } ].concat( withShades ? ds.DesignScale.SHADES.map( ( shade ) => ( { value: slug + '-' + shade, label: name + ' · ' + shade } ) ) : [] );
			} );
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
		// fixed: a standard row (h1, body...) keeps the code name it came with.
		slugOf( row ) {
			if ( row.derived ) {
				return row.token;
			}

			return row.saved || row.fixed ? row.slug : DesignView.slugify( row.name, row.list );
		}

		codeOf( row ) {
			if ( row.derived ) {
				return '$' + row.token;
			}

			const slug = this.slugOf( row );
			return slug ? DesignView.KINDS[ row.list ].code( slug ) : '';
		}

		varsOf( row ) {
			return row.derived ? '$' + row.token + '   var(--' + row.token + ')' : DesignView.KINDS[ row.list ].vars( this.slugOf( row ) );
		}

		// {count, files} or null. A color counts its shades too.
		usageOf( row ) {
			if ( row.derived ) {
				return this.usage[ row.token ] || null;
			}

			const key = DesignView.KINDS[ row.list ].usage( this.slugOf( row ) );
			const keys = row.list === 'colors' ? [ key, ...ds.DesignScale.SHADES.map( ( shade ) => key + '-' + shade ) ] : [ key ];
			const found = keys.map( ( k ) => this.usage[ k ] ).filter( Boolean );

			if ( ! found.length ) {
				return null;
			}

			return { count: found.reduce( ( sum, u ) => sum + u.count, 0 ), files: [ ...new Set( found.flatMap( ( u ) => u.files ) ) ] };
		}

		// Something changed: the lists made from the scale, list, menu counts, board.
		// Typing in a field on the right keeps that field: only the row heads are repainted then.
		changed() {
			this.dirty = true;
			this.derive();
			this.setStatus( 'Not saved yet' );
			this.renderNav();

			if ( this.side.contains( document.activeElement ) ) {
				this.menuRows().forEach( ( row ) => this.paintHead( row ) );
			} else {
				this.renderSide();
			}

			this.paintFaces();
			this.board.refresh();
		}

		// ---- Drawing ----

		render() {
			this.renderNav();
			this.renderSide();
			this.board.render();
		}

		// A floating card, as in Content > Media: its head (status, Save) stays at the top, the
		// lists under it scroll. One Save saves every menu.
		renderSide() {
			const scroll = this.sideBody ? this.sideBody.scrollTop : 0;
			const card = el( 'div', 'ds-itemed ds-tokens__card' );
			const head = el( 'header', 'ds-itemed__head ds-tokens__head' );
			const body = el( 'div', 'ds-itemed__body ds-tokens__body' );
			const save = el( 'button', 'ds-btn ds-btn--primary', 'Save' );

			save.type = 'button';
			save.title = 'Save the whole design, every menu (Ctrl+S). Writes theme.json, design.json and styles/_tokens.scss.';
			save.addEventListener( 'click', () => this.save() );
			this.statusEl = el( 'p', 'ds-tokens__status' );
			head.append( this.statusEl, save );

			this.info.lists.forEach( ( list ) => body.append( this.listHead( list ), this.listEl( list ) ) );

			if ( this.menu === 'output' ) {
				body.append( this.outputSide() );
			}

			body.append( el( 'p', 'ds-note ds-tokens__help', this.help() ) );
			card.append( head, body );
			this.side.replaceChildren( card );
			this.sideBody = body;
			body.scrollTop = scroll;
			this.paintStatus();
		}

		// A list's header: its name, how many, and + when it can grow. The one way to add anything.
		listHead( list ) {
			const head = el( 'div', 'ds-tokens__listhead' );
			const kind = DesignView.KINDS[ list ];

			head.append( el( 'span', 'ds-tokens__listname', kind.title ), el( 'span', 'ds-media__count', String( this.rows[ list ].length ) ) );

			if ( DesignView.ADDABLE.includes( list ) ) {
				const add = el( 'button', 'ds-iconbtn ds-tokens__add' );

				add.type = 'button';
				add.title = kind.group ? 'Add a bigger ' + kind.single : 'Add a ' + kind.single;
				add.innerHTML = DesignView.PLUS;
				add.addEventListener( 'click', () => this.add( list ) );
				head.append( add );
			}

			return head;
		}

		help() {
			return {
				colors: 'Use a color in SCSS as $color-x or var(--color-x); a shade as $color-x-light. The count is how often your styles and theme.json use the color or its shades. Only the colors themselves go into the block editor\'s color picker.',
				fonts: 'Use a font in SCSS as $font-x or var(--font-x). Font files are kept in the theme (assets/fonts) and deploy with it: visitors never call Google.',
				text: 'Sizes come from the base size and ratio in the middle: $text-x in SCSS, and the sizes the block editor offers. Styles: @include text-x; styles called h1-h6 and body are also the site\'s defaults for those tags.',
				spacing: 'Gaps, padding and margins: $space-x. Space above and below a section: $section-space-x. Also the block editor\'s spacing steps.',
				layout: 'max-width: $content-width; padding-inline: $gutter; border-radius: $radius-m.',
				effects: 'box-shadow: $shadow-m; border: $border; background: $overlay; transition: color $transition.',
				output: '',
			}[ this.menu ];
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

		emptyNote() {
			return el( 'p', 'ds-tokens__empty', 'None yet. Press + to add one.' );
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
			const item = ( menu ) => {
				const button = el( 'button', 'ds-item ds-media__filter' + ( this.menu === menu.id ? ' is-active' : '' ) );
				const count = menu.lists.length ? String( menu.lists.reduce( ( sum, list ) => sum + this.rows[ list ].length, 0 ) ) : 'CSS';

				button.type = 'button';
				button.append( el( 'span', '', menu.label ), el( 'span', 'ds-media__count', count ) );
				button.addEventListener( 'click', () => this.showMenu( menu.id ) );
				return button;
			};
			const menus = DesignView.MENUS.filter( ( menu ) => menu.id !== 'output' );

			head.append( el( 'span', '', 'Tokens' ) );
			this.nav.replaceChildren( head, ...menus.map( item ), el( 'div', 'ds-tokens__navsep' ), item( DesignView.MENUS.find( ( menu ) => menu.id === 'output' ) ) );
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
			// How often it is used; nothing at all when it is not (no "unused"/"new" noise).
			const uses = el( 'span', 'ds-tok__uses', used ? used.count + ( used.count === 1 ? ' use' : ' uses' ) : element ? 'all <' + element + '>' : '' );

			this.paintLook( row, look, value );
			uses.title = used ? 'Used in ' + used.files.join( ', ' ) : element ? 'The site\'s default for every <' + element + '>.' : '';
			uses.hidden = ! used && ! element;
			text.append( el( 'span', 'ds-tok__name', row.name || 'New ' + DesignView.KINDS[ row.list ].single ), el( 'code', 'ds-tok__code', this.codeOf( row ) || 'type a name' ) );
			row.dom.head.replaceChildren( look, text, value, uses );
		}

		// The small picture at the start of a row, and its value.
		paintLook( row, look, value ) {
			const S = ds.DesignScale;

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
				look.style.fontSize = Math.max( 9, Math.min( 22, row.max * 0.5 ) ) + 'px';
				value.textContent = S.range( row.min, row.max );
			} else if ( row.list === 'styles' ) {
				const css = ds.TextFields.styleCss( row, this );
				const size = this.rows.sizes.find( ( s ) => s.slug === row.size );

				look.classList.add( 'is-font' );
				look.textContent = 'Aa';
				look.style.fontFamily = css.fontFamily || '';
				look.style.fontWeight = css.fontWeight || '';
				look.style.textTransform = css.textTransform || '';
				value.textContent = [ size ? size.name : '', row.weight ].filter( Boolean ).join( ' · ' ) || '—';
			} else if ( row.list === 'space' ) {
				const bar = el( 'span', 'ds-tok__bar' + ( row.section ? ' is-section' : '' ) );

				look.classList.add( 'is-bars' );
				bar.style.width = Math.max( 3, Math.min( 26, row.max / ( row.section ? 8 : 3 ) ) ) + 'px';
				look.append( bar );
				value.textContent = S.range( row.min, row.max );
			} else if ( row.list === 'layout' || row.list === 'corners' ) {
				look.classList.add( 'is-shape', 'is-' + row.look );

				if ( row.look === 'radius' ) {
					look.style.borderRadius = Math.min( 14, row.px ) + 'px';
				}

				value.textContent = row.min !== undefined ? S.range( row.min, row.max ) : row.token === 'radius-full' ? 'full' : S.num( row.px, 1 ) + ' px';
			} else {
				look.classList.add( 'is-shape', 'is-' + row.look );

				if ( row.look === 'shadow' ) {
					look.style.boxShadow = row.css;
				} else if ( row.look === 'border' ) {
					look.style.border = row.css;
				} else if ( row.look === 'overlay' ) {
					look.style.background = row.css;
				}

				value.textContent = row.look === 'speed' ? S.num( this.scale.effects.speed ) + ' ms' : '';
			}
		}

		fontName( slug ) {
			const row = this.rows.fonts.find( ( r ) => this.slugOf( r ) === slug );
			return row ? row.name || slug : slug + ' (not found)';
		}

		// fromBoard: clicked on the board, so bring its row into view on the right.
		select( key, fromBoard = false ) {
			const menu = DesignView.MENUS.find( ( m ) => m.lists.some( ( list ) => this.rows[ list ].some( ( row ) => row.key === key ) ) );

			this.selected = key;

			if ( menu && menu.id !== this.menu ) {
				this.menu = menu.id;
				this.render();
			} else {
				this.renderSide();
				this.board.refresh();
			}

			if ( fromBoard ) {
				this.current()?.dom?.box.scrollIntoView( { block: 'nearest' } );
			}
		}

		add( list ) {
			const group = DesignView.KINDS[ list ].group;

			if ( group ) {
				this.addStep( list, group, 1 );
				return;
			}

			const row = { key: this.newKey(), list, name: '', slug: '', saved: false };

			if ( list === 'colors' ) {
				row.color = '#888888';
			} else if ( list === 'fonts' ) {
				Object.assign( row, { fontFamily: 'system-ui, sans-serif', family: '', id: '', faces: [], fallback: '' } );
			} else {
				Object.assign( row, { font: '', size: 'm', weight: '', lineHeight: 'body', letterSpacing: '', uppercase: false } );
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
			const slug = this.slugOf( row );
			const mine = ( ref ) => ref === slug || ds.DesignScale.SHADES.some( ( shade ) => ref === slug + '-' + shade );
			const refs = row.list === 'colors' ? Object.entries( this.scale.effects ).filter( ( [ key, ref ] ) => /Color$/.test( key ) && mine( ref ) ) : [];

			if ( used && ! window.confirm( what + ' is used ' + used.count + ( used.count === 1 ? ' time' : ' times' ) + ' in ' + used.files.join( ', ' ) + '.\n\nAfter Save those styles stop compiling until you change them. Remove it anyway?' ) ) {
				return;
			}

			// Text styles that use this font would point at nothing: they let go of it.
			if ( row.list === 'fonts' ) {
				this.rows.styles.forEach( ( style ) => {
					if ( style.font === slug ) {
						style.font = '';
					}
				} );
			}

			const list = this.rows[ row.list ];

			list.splice( list.indexOf( row ), 1 );

			// Effects that used this color take the first color left (said in the status).
			if ( refs.length && this.rows.colors.length ) {
				const first = this.slugOf( this.rows.colors[ 0 ] );

				refs.forEach( ( [ key, ref ] ) => ( this.scale.effects[ key ] = first + ref.slice( slug.length ) ) );
			}

			this.selected = null;
			this.render();
			this.changed();

			if ( refs.length ) {
				this.setStatus( 'Not saved yet. Effects used ' + what + ': they use ' + ( this.rows.colors[ 0 ].name || 'the first color' ) + ' now.' );
			}
		}

		// One more step at the big end (dir 1) or the small end (dir -1) of a scale.
		addStep( list, group, dir ) {
			const S = ds.DesignScale;
			const range = this.scale[ group ].range;
			const at = dir > 0 ? 1 : 0;
			const next = range[ at ] + dir;

			if ( next > S.HIGHEST || next < S.LOWEST ) {
				this.setStatus( dir > 0 ? 'The biggest step is ' + S.NAMES[ S.HIGHEST ].toUpperCase() + '.' : 'The smallest step is ' + S.NAMES[ S.LOWEST ].toUpperCase() + '.', true );
				return;
			}

			range[ at ] = next;
			this.derive();
			this.selected = list + ':' + this.rows[ list ].find( ( row ) => row.e === next ).token;
			this.render();
			this.changed();
		}

		// Takes the end step out of a scale (never m). Styles that used that size let go of it.
		removeStep( row ) {
			const group = DesignView.KINDS[ row.list ].group;
			const range = this.scale[ group ].range;
			const used = this.usageOf( row );

			if ( used && ! window.confirm( row.name + ' is used ' + used.count + ( used.count === 1 ? ' time' : ' times' ) + ' in ' + used.files.join( ', ' ) + '.\n\nAfter Save those styles stop compiling until you change them. Remove it anyway?' ) ) {
				return;
			}

			range[ row.e > 0 ? 1 : 0 ] = row.e > 0 ? row.e - 1 : row.e + 1;

			if ( row.list === 'sizes' ) {
				this.rows.styles.forEach( ( style ) => {
					if ( style.size === row.slug ) {
						style.size = '';
					}
				} );
			}

			this.selected = null;
			this.render();
			this.changed();
		}

		// Back to the standard values for some groups of the scale ('text', 'space'...).
		resetScale( groups ) {
			groups.forEach( ( group ) => ( this.scale[ group ] = ds.DesignScale.clone( this.defaults[ group ] ) ) );

			if ( groups.includes( 'effects' ) ) {
				const slugs = this.rows.colors.map( ( row ) => this.slugOf( row ) );

				Object.keys( this.scale.effects ).forEach( ( key ) => {
					const ref = this.scale.effects[ key ];

					if ( /Color$/.test( key ) && ! this.colorHex( ref ) && slugs.length ) {
						this.scale.effects[ key ] = slugs[ 0 ] + ref.slice( 'primary'.length );
					}
				} );
			}

			this.board.render();
			this.changed();
		}

		// ---- The open row's fields ----

		fields( row ) {
			if ( row.derived ) {
				return this.derivedFields( row );
			}

			const kind = DesignView.KINDS[ row.list ];
			const box = el( 'div', 'ds-tok__fields ds-cv' );
			const code = el( 'code', 'ds-tokens__codeline' );
			const paintCode = () => {
				const slug = this.slugOf( row );
				code.textContent = slug ? kind.vars( slug ) : 'Type a name first';
			};
			const placeholder = { colors: 'e.g. Primary', fonts: 'e.g. Heading', styles: 'e.g. Lead' }[ row.list ];
			const name = this.textField( row.name, placeholder, ( value ) => {
				row.name = value;
				paintCode();
			} );

			name.classList.add( 'ds-tokens__namefield' );
			box.append( this.fieldRow( 'T', 'Name', name ) );
			box.append( this.fieldRow( '$', 'In SCSS', code, row.saved || row.fixed ? 'Fixed, so renaming never breaks your styles.' : 'Made from the name until you save; then fixed.' ) );
			paintCode();

			if ( row.list === 'colors' ) {
				box.append( this.colorField( row ), this.shadesField( row ) );
			} else if ( row.list === 'fonts' ) {
				box.append( this.fonts.build( row ) );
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

		// A token made from the scale: what it is, nothing to type (the numbers are in the middle).
		derivedFields( row ) {
			const box = el( 'div', 'ds-tok__fields ds-cv' );
			const code = el( 'code', 'ds-tokens__codeline', this.varsOf( row ) );
			const css = el( 'code', 'ds-tokens__codeline', row.css );

			box.append( this.fieldRow( '$', 'In SCSS', code ), this.fieldRow( '=', 'CSS', css ) );

			if ( row.min !== undefined ) {
				box.append( this.fieldRow( '▯', 'Phone → desktop', el( 'span', 'ds-tokens__plain', ds.DesignScale.range( row.min, row.max ) ), 'Grows smoothly from ' + ds.DesignScale.VIEW_MIN + ' to ' + ds.DesignScale.VIEW_MAX + ' px wide.' ) );
			}

			box.append( el( 'p', 'ds-props__help ds-tokens__stylenote', ( row.help ? row.help + ' ' : '' ) + 'Made from the numbers in the middle: change those to change it.' ) );

			const group = DesignView.KINDS[ row.list ].group;

			if ( group && row.e !== undefined ) {
				const range = this.scale[ group ].range;
				const links = el( 'div', 'ds-tokens__links' );

				if ( row.e === range[ 0 ] && range[ 0 ] > ds.DesignScale.LOWEST ) {
					const smaller = el( 'button', 'ds-linkbtn', 'Add a smaller step (' + ds.DesignScale.NAMES[ range[ 0 ] - 1 ].toUpperCase() + ')' );

					smaller.type = 'button';
					smaller.addEventListener( 'click', () => this.addStep( row.list, group, -1 ) );
					links.append( smaller );
				}

				if ( row.e !== 0 && ( row.e === range[ 0 ] || row.e === range[ 1 ] ) ) {
					const remove = el( 'button', 'ds-linkbtn is-danger', 'Remove ' + DesignView.KINDS[ row.list ].single );

					remove.type = 'button';
					remove.title = 'Only the smallest and the biggest step can go, so the steps stay in order.';
					remove.addEventListener( 'click', () => this.removeStep( row ) );
					links.append( remove );
				}

				if ( links.children.length ) {
					box.append( links );
				}
			}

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

		// The color mark is the color itself; clicking it opens the system color picker.
		// Used on the right and on the board's color cards.
		colorPicker( row, onPick ) {
			const mark = el( 'label', 'ds-cv__mark ds-tokens__pick' );
			const picker = el( 'input' );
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
				sync();
				onPick( picker.value );
				this.changed();
			} );
			mark.title = 'Pick a color';
			mark.append( picker );
			sync();

			return { mark, sync };
		}

		colorField( row ) {
			let pick = null;
			const hex = this.textField( row.color, '#1a1a2e', ( value ) => {
				row.color = value;
				pick.sync();
			} );

			pick = this.colorPicker( row, ( value ) => ( hex.value = value ) );

			return this.fieldRow( pick.mark, 'Color', hex, '#rgb or #rrggbb. Click the square for a picker.' );
		}

		// The seven shades, small; a click copies one.
		shadesField( row ) {
			const strip = el( 'div', 'ds-tokens__shades' );
			const shades = ds.DesignScale.shades( row.color, this.scale.shades ) || [];
			const slug = this.slugOf( row );

			shades.forEach( ( hex, i ) => {
				const chip = el( 'button', 'ds-tokens__shade' );
				const code = '$color-' + slug + '-' + ds.DesignScale.SHADES[ i ];

				chip.type = 'button';
				chip.style.background = hex;
				chip.title = code + '  ' + hex + ' · click to copy the name';
				chip.addEventListener( 'click', () => DesignView.copy( code ) );
				strip.append( chip );
			} );

			return this.fieldRow( '◐', 'Shades', strip, 'Ultra light to ultra dark: $color-' + ( slug || 'x' ) + '-light … -ultra-dark. The ladder is in the middle.' );
		}

		static copy( text ) {
			const done = () => ds.Toast.show( 'Copied ' + text, 'ok' );

			if ( navigator.clipboard ) {
				navigator.clipboard.writeText( text ).then( done, () => ds.Toast.show( 'Could not copy', 'bad' ) );
			}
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

		// ---- Output ----

		outputSide() {
			const box = el( 'div', 'ds-tokens__out' );
			const file = ( name, what ) => {
				const row = el( 'div', 'ds-tokens__file' );

				row.append( el( 'code', '', name ), el( 'span', '', what ) );
				return row;
			};

			box.append(
				el( 'div', 'ds-tokens__listhead', 'What Save writes' ),
				file( 'styles/_tokens.scss', 'every token, between the desk-design markers (your own lines stay)' ),
				file( 'theme.json', 'colors, fonts, text and spacing sizes (the block editor\'s pickers)' ),
				file( 'design.json', 'the scale\'s numbers and the text styles' ),
				file( 'assets/css/main.css', 'compiled, with the :root variables' ),
				this.text.typedList()
			);

			return box;
		}

		// The generated block for what is on screen now (saved or not), from the server.
		async preview() {
			return ds.Api.previewDesign( this.collect() );
		}

		// ---- Sizes typed into the SCSS ----

		async replaceSize( item, step ) {
			const ok = window.confirm(
				'Write $text-' + step.slug + ' (' + step.name + ', ' + ds.TextFields.sizeLabel( step ) + ') instead of font-size: ' + item.value + '?\n\n' +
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
					( result.count ? 'Swapped ' + result.count + ( result.count === 1 ? ' size' : ' sizes' ) + ' for ' + step.name + '.' : 'Nothing to swap.' ) +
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
				scale: this.scale,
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

				if ( chosen && ! chosen.derived ) {
					chosen.slug = this.slugOf( chosen );
				}

				this.dirty = false;
				await this.load();
				this.render();
				this.setStatus( error ? 'Saved, but SCSS has an error: ' + error : 'Saved', Boolean( error ) );
				ds.Toast.show( error ? 'Design saved, but the SCSS has an error: ' + error : 'Design saved', error ? 'warn' : 'ok' );
				this.onSaved();
			} catch ( error ) {
				this.dirty = true;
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
