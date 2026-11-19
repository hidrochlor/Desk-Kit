( function ( ds ) {
	'use strict';

	// Artefacts: the theme's files as folders and files. Everything starts collapsed;
	// opening a file opens the folders above it.
	class FileTree {
		constructor( container, onOpen ) {
			this.container = container;
			this.onOpen = onOpen;
			this.buttons = new Map();
			this.active = null;
		}

		async load() {
			const nodes = await ds.Api.tree();
			const openPaths = this.openFolders();

			this.buttons.clear();
			this.container.replaceChildren( ...nodes.map( ( node ) => this.build( node, openPaths ) ) );
			this.setActive( this.active );
		}

		// Remember which folders are open so a refresh does not close them.
		openFolders() {
			return new Set( [ ...this.container.querySelectorAll( 'details[open]' ) ].map( ( d ) => d.dataset.path ) );
		}

		build( node, openPaths ) {
			if ( node.type === 'file' ) {
				const ext = node.name.split( '.' ).pop().toLowerCase();
				const button = document.createElement( 'button' );
				const dot = document.createElement( 'span' );

				button.type = 'button';
				button.className = 'ds-item ds-item--file';
				button.title = node.path;
				dot.className = 'ds-ext ds-ext--' + ext;
				dot.textContent = ext;
				button.append( dot, document.createTextNode( node.name ) );
				button.addEventListener( 'click', () => this.onOpen( node.path ) );
				this.buttons.set( node.path, button );
				return button;
			}

			const details = document.createElement( 'details' );
			details.className = 'ds-dir';
			details.dataset.path = node.path;
			details.open = openPaths.has( node.path );

			const summary = document.createElement( 'summary' );
			const count = document.createElement( 'span' );

			count.className = 'ds-dir__count';
			count.textContent = this.countFiles( node );
			summary.append( document.createTextNode( node.name ), count );

			const body = document.createElement( 'div' );
			body.className = 'ds-dir__body';
			body.append( ...node.children.map( ( child ) => this.build( child, openPaths ) ) );

			details.append( summary, body );
			return details;
		}

		countFiles( node ) {
			return node.children.reduce(
				( total, child ) => total + ( child.type === 'file' ? 1 : this.countFiles( child ) ),
				0
			);
		}

		setActive( path ) {
			this.active = path;
			this.buttons.forEach( ( button, p ) => button.classList.toggle( 'is-active', p === path ) );

			const button = this.buttons.get( path );

			for ( let node = button && button.parentElement; node; node = node.parentElement ) {
				if ( node.tagName === 'DETAILS' ) {
					node.open = true;
				}
			}
		}

		showError( message ) {
			this.container.textContent = message;
		}
	}

	ds.FileTree = FileTree;
} )( window.DeskStudio );
