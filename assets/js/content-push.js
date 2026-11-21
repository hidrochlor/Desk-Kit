( function ( ds ) {
	'use strict';

	function el( tag, className, text ) {
		const node = document.createElement( tag );

		if ( className ) {
			node.className = className;
		}

		if ( text !== undefined && text !== null ) {
			node.textContent = text;
		}

		return node;
	}

	const MEDIA_BATCH = 20;
	const ITEM_BATCH = 10;
	const STATE_LABEL = { new: 'New', changed: 'Changed', same: 'Same', missing: 'Not on server' };

	// The Deploy panel's Content tab: sends this laptop's pages, Content hub items and Media
	// Library entries to the server's WordPress (Desk_Studio_Content_Push -> Runtime's
	// Desk_Content_Receiver). Never touches what the server made itself.
	class ContentPush {
		// panel: the DeployPanel (body, foot, title, setPill, btn, busy).
		constructor( panel ) {
			this.panel = panel;
			this.target = 'staging';
			this.review = null;
			this.settings = null;
		}

		async load() {
			const panel = this.panel;

			panel.title.textContent = 'Send content';
			panel.setPill( 'Checking…', '' );
			panel.body.replaceChildren( el( 'p', 'ds-deploy__note', 'Comparing this laptop\'s content with ' + this.target + '…' ) );
			panel.foot.replaceChildren();

			try {
				this.settings = await ds.Api.deploySettings();

				if ( this.target === 'live' && ! this.settings.liveOn ) {
					this.target = 'staging';
				}

				this.review = await ds.Api.contentReview( this.target );
			} catch ( error ) {
				panel.setPill( 'Not ready', 'is-bad' );
				panel.body.replaceChildren( this.targets(), el( 'p', 'ds-deploy__error', error.message || 'Could not compare.' ) );

				const open = panel.btn( 'Open Settings > Deploy', '', () => {
					panel.close();
					panel.hooks.openSettings();
				} );

				panel.foot.replaceChildren( el( 'span', 'ds-deploy__note' ), open, panel.btn( 'Try again', '', () => this.load() ) );
				return;
			}

			this.render();
		}

		// Staging | Live switch (live only once it is set up).
		targets() {
			const seg = el( 'div', 'ds-deploy__seg' );

			[ [ 'staging', 'Staging' ], [ 'live', 'Live' ] ].forEach( ( [ key, label ] ) => {
				const button = this.panel.btn( label, this.target === key ? 'is-active' : '', () => {
					if ( this.target !== key && ! this.panel.busy ) {
						this.target = key;
						this.load();
					}
				} );

				button.disabled = key === 'live' && ! ( this.settings && this.settings.liveOn );
				button.title = button.disabled ? 'Set up live in Settings > Deploy' : 'Send content to ' + key;
				seg.append( button );
			} );

			return seg;
		}

		pending( list ) {
			return list.filter( ( item ) => item.state === 'new' || item.state === 'changed' || ( this.all && this.all.checked && item.state === 'same' ) );
		}

		render() {
			const panel = this.panel;
			const review = this.review;
			const count = ( list, state ) => list.filter( ( item ) => item.state === state ).length;
			const parts = [ this.targets() ];

			const summary = el( 'p', 'ds-deploy__pipe' );

			summary.textContent =
				'Items: ' + count( review.items, 'new' ) + ' new, ' + count( review.items, 'changed' ) + ' changed, ' + count( review.items, 'same' ) + ' up to date · ' +
				'Images: ' + count( review.media, 'new' ) + ' new, ' + count( review.media, 'changed' ) + ' changed, ' + count( review.media, 'same' ) + ' up to date';
			parts.push( summary );

			// New and changed items, one box per type.
			const types = [];

			review.items.forEach( ( item ) => {
				if ( item.state !== 'same' && ! types.includes( item.typeLabel ) ) {
					types.push( item.typeLabel );
				}
			} );

			types.forEach( ( label ) => {
				const list = review.items.filter( ( item ) => item.typeLabel === label && item.state !== 'same' );
				const box = panel.box( label, list.length + ( list.length === 1 ? ' item' : ' items' ) );

				list.forEach( ( item ) => {
					const row = el( 'div', 'ds-deploy__file ds-deploy__hist' );

					row.append( el( 'span', 'ds-deploy__tag' + ( item.state === 'new' ? ' is-live' : '' ), STATE_LABEL[ item.state ] ), el( 'span', 'ds-deploy__path', item.title ) );

					if ( item.status !== 'publish' ) {
						row.append( el( 'span', 'ds-deploy__meta', item.status ) );
					}

					box.append( row );
				} );

				parts.push( box );
			} );

			const media = review.media.filter( ( item ) => item.state === 'new' || item.state === 'changed' );

			if ( media.length ) {
				const box = panel.box( 'Images (Media Library entries)', media.length + ( media.length === 1 ? ' image' : ' images' ) );

				media.forEach( ( item ) => {
					const row = el( 'div', 'ds-deploy__file' );

					row.append( el( 'span', 'ds-deploy__tag' + ( item.state === 'new' ? ' is-live' : '' ), STATE_LABEL[ item.state ] ), el( 'span', 'ds-deploy__path', item.file ) );
					box.append( row );
				} );

				parts.push( box );
			}

			const missing = review.media.filter( ( item ) => item.state === 'missing' );

			if ( missing.length ) {
				parts.push( el( 'p', 'ds-deploy__warn', missing.length + ( missing.length === 1 ? ' image is' : ' images are' ) + ' not on ' + this.target + ' yet: ' + missing.map( ( item ) => item.file ).join( ', ' ) + '. Deploy files first (Files tab); until then ' + ( missing.length === 1 ? 'it is' : 'they are' ) + ' skipped.' ) );
			}

			if ( review.gone.length ) {
				parts.push( el( 'p', 'ds-deploy__note', review.gone.length + ( review.gone.length === 1 ? ' item' : ' items' ) + ' sent earlier no longer exist here and stay on the server: ' + review.gone.map( ( item ) => item.title ).join( ', ' ) + '. Remove them in that site\'s WordPress if you want them gone.' ) );
			}

			const allLine = el( 'label', 'ds-deploy__tick ds-deploy__note' );

			this.all = document.createElement( 'input' );
			this.all.type = 'checkbox';
			this.all.addEventListener( 'change', () => this.updateButton() );
			allLine.append( this.all, el( 'span', '', 'Also send the up-to-date ones again (if they were edited on the server, this puts this laptop\'s version back).' ) );
			parts.push( allLine );

			parts.push( el( 'p', 'ds-deploy__note', 'Sends pages and Content hub items with their fields and featured images; addresses and image ids are fixed for the server. Blog posts, comments and form entries made on the server are never touched. Nothing is deleted there.' ) );

			panel.body.replaceChildren( ...parts );

			this.sendButton = panel.btn( '', 'ds-btn--primary', () => this.send() );
			this.confirm = null;

			const footer = [ el( 'span', 'ds-deploy__note', '' ), panel.btn( 'Close', '', () => panel.close() ) ];

			if ( this.target === 'live' ) {
				this.confirm = document.createElement( 'input' );
				this.confirm.className = 'ds-deploy__confirm';
				this.confirm.placeholder = 'type live';
				this.confirm.addEventListener( 'input', () => this.updateButton() );
				footer.push( this.confirm );
			}

			footer.push( this.sendButton );
			panel.foot.replaceChildren( ...footer );
			this.updateButton();
		}

		updateButton() {
			const total = this.pending( this.review.items ).length + this.pending( this.review.media ).length;

			this.sendButton.textContent = total ? 'Send ' + total + ' to ' + this.target : 'Nothing to send';
			this.sendButton.disabled = ! total || ( this.confirm && this.confirm.value.trim() !== 'live' );
			this.sendButton.classList.toggle( 'ds-btn--danger', this.target === 'live' );
			this.sendButton.classList.toggle( 'ds-btn--primary', this.target !== 'live' );
			this.panel.setPill( total ? total + ' to send' : 'Up to date', total ? '' : 'is-ok' );
		}

		// Images first (items point at them), then items, in small batches.
		async send() {
			const panel = this.panel;
			const confirm = this.confirm ? this.confirm.value.trim() : '';
			const media = this.pending( this.review.media ).map( ( item ) => item.uid );
			const items = this.pending( this.review.items ).map( ( item ) => item.uid );
			const total = media.length + items.length;
			const result = { created: 0, updated: 0, 'took over': 0, images: 0, errors: [], missing: [] };
			const progress = el( 'p', 'ds-deploy__note' );
			const bar = el( 'div', 'ds-deploy__bar' );
			const fill = el( 'span' );
			let sent = 0;

			bar.append( fill );
			panel.busy = true;
			panel.setPill( 'Sending…', '' );
			panel.body.replaceChildren( progress, bar );
			panel.foot.replaceChildren();

			const step = () => {
				progress.textContent = 'Sending to ' + this.target + ': ' + sent + ' of ' + total;
				fill.style.width = Math.round( ( sent / Math.max( 1, total ) ) * 100 ) + '%';
			};

			step();

			try {
				for ( let i = 0; i < media.length; i += MEDIA_BATCH ) {
					const batch = media.slice( i, i + MEDIA_BATCH );
					const out = await ds.Api.contentSend( this.target, 'media', batch, confirm );

					result.images += out.done.length;
					result.missing.push( ...( out.missing || [] ) );
					result.errors.push( ...( out.errors || [] ) );
					sent += batch.length;
					step();
				}

				for ( let i = 0; i < items.length; i += ITEM_BATCH ) {
					const batch = items.slice( i, i + ITEM_BATCH );
					const out = await ds.Api.contentSend( this.target, 'items', batch, confirm );

					out.done.forEach( ( done ) => {
						result[ done.action ] = ( result[ done.action ] || 0 ) + 1;
					} );
					result.errors.push( ...( out.errors || [] ) );
					sent += batch.length;
					step();
				}
			} catch ( error ) {
				result.errors.push( error.message || 'The server stopped answering.' );
			}

			panel.busy = false;
			this.showResult( result, sent, total );
		}

		showResult( result, sent, total ) {
			const panel = this.panel;
			const ok = ! result.errors.length && sent === total;
			const card = el( 'div', 'ds-deploy__result' + ( ok ? ' is-ok' : '' ) );
			const done = [];

			[ 'created', 'updated', 'took over' ].forEach( ( key ) => {
				if ( result[ key ] ) {
					done.push( result[ key ] + ' ' + key );
				}
			} );

			if ( result.images ) {
				done.push( result.images + ( result.images === 1 ? ' image' : ' images' ) );
			}

			const line = el( 'p', '' );

			line.append( el( 'strong', '', ok ? 'Content on ' + this.target : 'Sent with problems' ), document.createTextNode( ' · ' + ( done.length ? done.join( ', ' ) : 'nothing changed' ) ) );
			card.append( line );

			const url = this.target === 'live' ? this.settings.liveUrl : this.settings.stagingUrl;
			const row = el( 'div', 'ds-deploy__row' );

			row.append( panel.btn( '↗ View ' + this.target + ' site', 'ds-btn--primary', () => window.open( url + '/', '_blank', 'noopener' ) ) );
			card.append( row );

			const parts = [ card ];

			if ( result.missing.length ) {
				parts.push( el( 'p', 'ds-deploy__warn', 'Not on the server yet (deploy files first): ' + result.missing.join( ', ' ) ) );
			}

			if ( result.errors.length ) {
				parts.push( el( 'p', 'ds-deploy__error', result.errors.join( '\n' ) ) );
			}

			panel.setPill( ok ? 'Done' : 'Problems', ok ? 'is-ok' : 'is-bad' );
			panel.body.replaceChildren( ...parts );
			panel.foot.replaceChildren( el( 'span', 'ds-deploy__note' ), panel.btn( 'Check again', '', () => this.load() ), panel.btn( 'Close', '', () => panel.close() ) );
		}
	}

	ds.ContentPush = ContentPush;
} )( window.DeskStudio );
