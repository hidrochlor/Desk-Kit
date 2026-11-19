( function ( ds ) {
	'use strict';

	// Templates: header and footer (parts used on every page) and the page templates
	// (home, single, archive, ...). Opening a template shows that kind of page in the canvas.
	class TemplateList {
		constructor( container, newButton, { onOpenTemplate, onOpenPart, parts } ) {
			this.container = container;
			this.onOpenTemplate = onOpenTemplate;
			this.onOpenPart = onOpenPart;
			this.parts = parts; // PartStore, for header and footer
			this.items = [];
			this.buttons = new Map();
			this.active = null;

			new ds.NewDialog( newButton, {
				title: 'New template',
				label: 'Template name',
				placeholder: 'single-portfolio',
				hint: ( slug ) => 'Makes templates/' + slug + '.html. WordPress picks a template by its name, e.g. single-portfolio is used for one portfolio item.',
				create: async ( slug ) => {
					const template = await ds.Api.createTemplate( slug );
					await this.load();
					this.onOpenTemplate( template );
				},
			} );
		}

		find( slug ) {
			return this.items.find( ( item ) => item.slug === slug ) || null;
		}

		async load() {
			this.items = await ds.Api.templates();
			this.buttons.clear();

			const groups = [];
			const shared = [ 'header', 'footer' ].map( ( name ) => this.parts.find( name ) ).filter( Boolean );

			if ( shared.length ) {
				groups.push( this.group( 'Header and footer', shared.map( ( part ) => this.button( 'part:' + part.name, part.name, () => this.onOpenPart( part ) ) ) ) );
			}

			groups.push(
				this.group(
					'Page templates',
					this.items.map( ( item ) => this.button( 'tpl:' + item.slug, item.title, () => this.onOpenTemplate( item ) ) )
				)
			);

			this.container.replaceChildren( ...groups );
			this.setActive( this.active );
		}

		group( title, buttons ) {
			const box = document.createElement( 'div' );
			const heading = document.createElement( 'div' );

			box.className = 'ds-group';
			heading.className = 'ds-group__title';
			heading.textContent = title;
			box.append( heading, ...buttons );
			return box;
		}

		button( key, label, onClick ) {
			const button = document.createElement( 'button' );

			button.type = 'button';
			button.className = 'ds-item';
			button.textContent = label;
			button.addEventListener( 'click', onClick );
			this.buttons.set( key, button );
			return button;
		}

		// key: 'part:header' or 'tpl:index'
		setActive( key ) {
			this.active = key;
			this.buttons.forEach( ( button, k ) => button.classList.toggle( 'is-active', k === key ) );
		}
	}

	ds.TemplateList = TemplateList;
} )( window.DeskStudio );
