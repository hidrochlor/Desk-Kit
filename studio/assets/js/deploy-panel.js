( function ( ds ) {
	'use strict';

	// Small DOM helper: el( 'div', 'ds-x', 'text' ).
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

	function bytes( size ) {
		if ( size >= 1048576 ) {
			return ( size / 1048576 ).toFixed( 1 ) + ' MB';
		}

		return Math.max( 1, Math.round( size / 1024 ) ) + ' KB';
	}

	function ago( seconds ) {
		const diff = Math.max( 0, Date.now() / 1000 - seconds );

		if ( diff < 90 ) {
			return 'just now';
		}

		if ( diff < 5400 ) {
			return Math.round( diff / 60 ) + ' min ago';
		}

		if ( diff < 129600 ) {
			return Math.round( diff / 3600 ) + ' h ago';
		}

		return Math.round( diff / 86400 ) + ' days ago';
	}

	const GROUPS = [
		[ 'theme', 'Theme', 'themes/desk-theme/' ],
		[ 'runtime', 'Runtime plugin', 'plugins/desk-runtime/' ],
		[ 'content', 'Content', 'desk-content/' ],
		[ 'uploads', 'Uploads', 'uploads/' ],
		[ 'other', 'Other', '' ],
	];

	// Hostinger's GitHub app pulls on its own schedule (often a few minutes). Look every 3 s for
	// the first minute, then every 10 s, for up to 10 minutes.
	const VERIFY_EVERY = 3000;
	const VERIFY_SLOW = 10000;
	const VERIFY_FOR = 600000;

	function duration( seconds ) {
		return seconds < 60 ? seconds + ' s' : Math.floor( seconds / 60 ) + ' min ' + ( seconds % 60 ) + ' s';
	}

	// The cloud icon in the canvas bar: review what goes, send it to staging, see it arrive,
	// promote it to live, or go back. The server side is Desk_Studio_Deploy.
	class DeployPanel {
		// hooks.unsaved(): a sentence about unsaved work in Studio, or ''.
		// hooks.openSettings(): Settings > Deploy.
		constructor( root, button, hooks ) {
			this.root = root;
			this.button = button;
			this.hooks = hooks;
			this.review = null;
			this.result = null; // the last send / go back: { short, id, subject }
			this.busy = false;
			this.verifyTimer = null;

			this.title = root.querySelector( '.ds-deploy__title' );
			this.pill = root.querySelector( '.ds-deploy__pill' );
			this.body = root.querySelector( '.ds-deploy__body' );
			this.foot = root.querySelector( '.ds-deploy__foot' );

			button.addEventListener( 'click', () => ( root.hidden ? this.open() : this.close() ) );
			root.querySelector( '.ds-deploy__close' ).addEventListener( 'click', () => this.close() );
			document.addEventListener( 'keydown', ( event ) => {
				if ( event.key === 'Escape' && ! root.hidden && ! this.busy ) {
					event.preventDefault();
					this.close();
				}
			} );
		}

		open() {
			this.root.hidden = false;
			this.button.classList.add( 'is-active' );
			this.load();
		}

		close() {
			if ( this.busy ) {
				return;
			}

			this.root.hidden = true;
			this.button.classList.remove( 'is-active' );
			this.stopVerify();
		}

		// ---- Review ----

		async load() {
			this.stopVerify();
			this.result = null;
			this.steps = null;

			this.setPill( 'Checking…', '' );
			this.title.textContent = 'Deploy to staging';
			this.body.replaceChildren( el( 'p', 'ds-deploy__note', 'Building styles and asking GitHub' ) );
			this.body.firstChild.append( ds.Dots.make() );
			this.foot.replaceChildren();

			try {
				this.review = await ds.Api.deployReview();
			} catch ( error ) {
				this.setPill( 'Error', 'is-bad' );
				this.body.replaceChildren( el( 'p', 'ds-deploy__error', error.message || 'Could not check.' ) );
				return;
			}

			this.render();
		}

		render() {
			const review = this.review;

			if ( ! review.settings.stagingUrl ) {
				this.renderSetup();
				return;
			}

			if ( review.empty && ! this.hooks.unsaved() ) {
				this.renderStatus();
				return;
			}

			this.renderReview();
		}

		renderSetup() {
			this.setPill( 'Not set up', '' );
			const box = el( 'div', 'ds-deploy__empty' );
			const button = el( 'button', 'ds-btn ds-btn--primary', 'Open Settings > Deploy' );

			button.type = 'button';
			button.addEventListener( 'click', () => {
				this.close();
				this.hooks.openSettings();
			} );
			box.append( el( 'p', '', 'Studio needs the staging site\'s address first.' ), button );
			this.body.replaceChildren( box );
			this.foot.replaceChildren();
		}

		renderReview() {
			const review = this.review;
			const unsaved = this.hooks.unsaved();
			const checks = [ { ok: ! unsaved, label: 'Files saved', detail: unsaved } ].concat( review.checks );
			const failing = checks.filter( ( check ) => ! check.ok );

			this.setPill( failing.length ? 'Not ready' : 'Ready', failing.length ? 'is-bad' : 'is-ok' );

			const parts = [ this.pipelineLine(), this.checkList( checks ) ];

			GROUPS.forEach( ( [ key, label, prefix ] ) => {
				const files = review.files.filter( ( file ) => file.group === key && ! file.held );

				if ( files.length ) {
					parts.push( this.fileGroup( label, prefix, files ) );
				}
			} );

			// Switched off in Settings > Deploy: they wait here.
			const held = review.files.filter( ( file ) => file.held );

			if ( held.length ) {
				const counts = {};
				const line = el( 'p', 'ds-deploy__note' );
				const link = el( 'button', 'ds-deploy__link', 'Settings > Deploy' );

				held.forEach( ( file ) => {
					const name = file.label ? file.label + 's' : GROUPS.find( ( group ) => group[ 0 ] === file.group )[ 1 ];

					counts[ name ] = ( counts[ name ] || 0 ) + 1;
				} );
				link.type = 'button';
				link.addEventListener( 'click', () => {
					this.close();
					this.hooks.openSettings();
				} );
				line.append(
					document.createTextNode( 'Not sent, switched off in ' ),
					link,
					document.createTextNode( ': ' + Object.entries( counts ).map( ( [ name, count ] ) => count + ' ' + name.toLowerCase() ).join( ', ' ) + '. They wait here.' )
				);
				parts.push( line );
			}

			if ( review.unpushed.length ) {
				const box = this.box( 'Commits not sent yet', review.unpushed.length + ( review.unpushed.length === 1 ? ' commit' : ' commits' ) );

				review.unpushed.forEach( ( commit ) => {
					const row = el( 'div', 'ds-deploy__file' );

					row.append( el( 'code', 'ds-deploy__sha', commit.sha ), el( 'span', 'ds-deploy__path', commit.subject ) );
					box.append( row );
				} );
				parts.push( box );
			}

			if ( review.warn.length ) {
				parts.push( el( 'p', 'ds-deploy__warn', 'Big files (over 25 MB): ' + review.warn.join( ', ' ) + '. They slow every clone of the repository.' ) );
			}

			// Images the theme or content now points at, but Uploads is switched off: they would be
			// missing on the server (a new or renamed image).
			if ( review.needs && review.needs.length ) {
				const line = el( 'p', 'ds-deploy__warn' );
				const link = el( 'button', 'ds-deploy__link', 'switch Uploads on' );

				link.type = 'button';
				link.addEventListener( 'click', () => {
					this.close();
					this.hooks.openSettings();
				} );
				line.append(
					document.createTextNode( 'Used by what you send, but waiting here (Uploads is off): ' + review.needs.map( ( path ) => path.replace( /^uploads\//, '' ) ).join( ', ' ) + '. They would show nothing on the server; ' ),
					link,
					document.createTextNode( ' in Settings > Deploy for this deploy.' )
				);
				parts.push( line );
			}

			// Deleted uploads: kept on the server unless ticked.
			this.removeBox = null;

			if ( review.deleted.length ) {
				const line = el( 'label', 'ds-deploy__warn ds-deploy__tick' );
				const box = document.createElement( 'input' );
				const count = review.deleted.length;

				box.type = 'checkbox';
				box.addEventListener( 'change', () => {
					this.markDeleted( box.checked );
					this.updateSend();
				} );
				this.removeBox = box;
				line.append(
					box,
					el( 'span', '', ( count === 1 ? '1 upload was' : count + ' uploads were' ) + ' deleted here. ' + ( count === 1 ? 'It stays' : 'They stay' ) + ' on the server unless you tick this: also remove deleted uploads from the server. Anything on the server still showing ' + ( count === 1 ? 'it' : 'them' ) + ' would break.' )
				);
				parts.push( line );
			}

			const label = el( 'label', 'ds-deploy__label', 'Message (filled in for you, edit if you like)' );

			this.message = document.createElement( 'textarea' );
			this.message.className = 'ds-deploy__message';
			this.message.rows = 2;
			this.message.value = review.message;
			parts.push( label, this.message );

			this.body.replaceChildren( ...parts );

			const note = el( 'span', 'ds-deploy__note', 'Pushes main to GitHub. Hostinger copies it to staging.' );
			const cancel = this.btn( 'Cancel', '', () => this.close() );
			const send = this.btn( 'Deploy to staging', 'ds-btn--primary', () => this.send() );

			this.sendButton = send;
			this.failing = failing.length > 0;
			this.foot.replaceChildren( note, cancel, send );
			this.updateSend();
		}

		// Something to send: files, commits, or deleted uploads once their tick says to remove them.
		updateSend() {
			const review = this.review;
			const files = review.files.filter( ( file ) => ! file.held && ! ( file.group === 'uploads' && file.state === 'D' ) ).length;
			const removing = this.removeBox && this.removeBox.checked;

			this.sendButton.disabled = this.failing || ( ! files && ! review.unpushed.length && ! removing );
			this.sendButton.title = this.sendButton.disabled && ! this.failing ? 'Nothing to send: tick "also remove deleted uploads" to send the deletions' : '';
		}

		markDeleted( remove ) {
			this.body.querySelectorAll( '.ds-deploy__file.is-deleted-upload .ds-deploy__size' ).forEach( ( node ) => {
				node.textContent = remove ? 'removed from the server too' : 'stays on the server';
				node.classList.toggle( 'is-bad', remove );
			} );
		}

		pipelineLine() {
			const pipe = this.review.pipeline;
			const line = el( 'div', 'ds-deploy__pipe' );
			const staging = el( 'span', '', 'Staging ' );

			staging.append( el( 'code', 'ds-deploy__sha', pipe.staging.sha || '—' ) );
			line.append( staging, el( 'span', 'ds-deploy__arrow', '→' ) );

			let live;

			if ( ! pipe.live.on ) {
				live = 'Live: not set up';
			} else if ( ! pipe.live.exists ) {
				live = 'Live: nothing sent yet';
			} else if ( pipe.live.behind ) {
				live = 'Live: ' + pipe.live.behind + ( pipe.live.behind === 1 ? ' version' : ' versions' ) + ' behind staging';
			} else {
				live = 'Live: same as staging';
			}

			line.append( el( 'span', '', live ) );
			return line;
		}

		checkList( checks ) {
			const list = el( 'ul', 'ds-deploy__checks' );

			checks.forEach( ( check ) => {
				const item = el( 'li', check.ok ? 'is-ok' : 'is-bad' );

				item.append( el( 'span', 'ds-deploy__mark', check.ok ? '✓' : '✕' ), el( 'span', '', check.label ) );

				if ( ! check.ok && check.detail ) {
					item.append( el( 'span', 'ds-deploy__detail', check.detail ) );
				}

				list.append( item );
			} );

			return list;
		}

		box( title, meta ) {
			const box = el( 'div', 'ds-deploy__box' );
			const head = el( 'div', 'ds-deploy__boxhead' );

			head.append( el( 'span', '', title ), el( 'span', 'ds-deploy__meta', meta ) );
			box.append( head );
			return box;
		}

		fileGroup( label, prefix, files ) {
			const total = files.reduce( ( sum, file ) => sum + file.size, 0 );
			const unit = prefix === 'desk-content/' ? [ ' item', ' items' ] : [ ' file', ' files' ];
			const meta = files.length + ( files.length === 1 ? unit[ 0 ] : unit[ 1 ] ) + ( prefix === 'uploads/' && total ? ' · ' + bytes( total ) : '' );
			const box = this.box( label, meta );

			files.forEach( ( file ) => {
				const deletedUpload = file.group === 'uploads' && file.state === 'D';
				const row = el( 'div', 'ds-deploy__file' + ( deletedUpload ? ' is-deleted-upload' : '' ) );

				// Content files show what they hold ("Car · Toyota Corolla"), not their file name.
				const name = file.title !== undefined ? ( file.label || '' ) + ' · ' + ( file.title || '(no title)' ) : prefix && file.path.startsWith( prefix ) ? file.path.slice( prefix.length ) : file.path;

				row.append( el( 'span', 'ds-deploy__state is-' + file.state, file.state ), el( 'span', 'ds-deploy__path', name ) );
				row.title = file.path;

				if ( deletedUpload ) {
					row.append( el( 'span', 'ds-deploy__size', 'stays on the server' ) );
				} else if ( file.group === 'uploads' && file.size ) {
					row.append( el( 'span', 'ds-deploy__size', bytes( file.size ) ) );
				}

				box.append( row );
			} );

			return box;
		}

		// ---- Sending, then seeing it arrive ----

		async send() {
			const message = this.message.value.trim();

			if ( ! message ) {
				this.message.focus();
				return;
			}

			await this.run( () => ds.Api.deploySend( message, Boolean( this.removeBox && this.removeBox.checked ) ), message );
		}

		async goBack( item ) {
			if ( ! window.confirm( 'Go back: undo "' + item.subject + '"?\n\nStudio adds a new commit that reverses that deploy (uploads stay) and sends it to staging. Live does not change until you promote.' ) ) {
				return;
			}

			await this.run( () => ds.Api.deployBack( item.sha ), 'Go back: ' + item.subject );
		}

		// Shows the steps while the request runs, then waits for staging to show the new version.
		async run( request, subject ) {
			this.busy = true;
			this.stopVerify();
			this.title.textContent = 'Deploy to staging';
			this.setPill( 'Sending…', '' );

			const steps = el( 'ul', 'ds-deploy__steps' );
			const step = ( text ) => {
				const item = el( 'li', 'is-busy' );

				item.append( el( 'span', 'ds-deploy__mark' ), el( 'span', 'ds-deploy__steptext', text ), el( 'span', 'ds-deploy__meta' ) );
				steps.append( item );
				return item;
			};
			const built = step( 'Saved and built styles' );
			const committed = step( 'Committed' );
			const pushed = step( 'Pushed to GitHub' );
			const arrived = step( 'Hostinger updated staging' );

			this.body.replaceChildren( steps );
			this.foot.replaceChildren();

			let result;

			try {
				result = await request();
			} catch ( error ) {
				this.busy = false;
				[ built, committed, pushed, arrived ].forEach( ( item ) => item.classList.remove( 'is-busy' ) );
				this.setPill( 'Failed', 'is-bad' );
				this.body.append( el( 'p', 'ds-deploy__error', error.message || 'The deploy failed.' ) );
				this.foot.replaceChildren( this.btn( 'Back to review', '', () => this.load() ) );
				return;
			}

			this.busy = false;
			[ built, committed, pushed ].forEach( ( item ) => item.className = 'is-ok' );
			committed.querySelector( '.ds-deploy__steptext' ).textContent = 'Committed ' + result.short;
			committed.querySelector( '.ds-deploy__meta' ).textContent = result.files + ( result.files === 1 ? ' file' : ' files' );
			pushed.querySelector( '.ds-deploy__meta' ).textContent = 'main';

			this.result = { short: result.short, id: result.id, subject, arrived: false };

			// The rest of the panel: what is where now.
			try {
				this.review.pipeline = await ds.Api.deployPipeline();
			} catch ( error ) {
				// Keep the old one.
			}

			this.review.empty = true;
			this.steps = { list: steps, arrived };
			this.renderStatus();
			this.verify( 'staging', result.id );
		}

		// Reads deploy.json on the site every few seconds until it shows id (or gives up).
		verify( target, id ) {
			const started = Date.now();
			const line = target === 'live' ? this.liveLine : this.steps && this.steps.arrived;

			const meta = () => line && line.querySelector( '.ds-deploy__meta' );
			const tick = async () => {
				let check;

				try {
					check = await ds.Api.deployCheck( target );
				} catch ( error ) {
					check = { match: false, error: error.message };
				}

				if ( this.root.hidden ) {
					return;
				}

				const seconds = Math.round( ( Date.now() - started ) / 1000 );

				if ( check.id === id ) {
					if ( line ) {
						line.className = 'is-ok';
						meta().textContent = 'arrived after ' + duration( seconds );
					}

					if ( target === 'staging' && this.result ) {
						this.result.arrived = true;
						this.setPill( 'Done', 'is-ok' );
						this.renderStatus();
					} else if ( target === 'live' ) {
						this.setPill( 'Live updated', 'is-ok' );
					}

					return;
				}

				if ( Date.now() - started > VERIFY_FOR ) {
					if ( line ) {
						line.className = 'is-bad';
						meta().textContent = 'not seen after ' + duration( seconds ) + '. Press Redeploy in hPanel > Git, then open this panel again';
					}

					this.setPill( 'Sent, not seen yet', 'is-bad' );
					return;
				}

				if ( line ) {
					meta().textContent = 'waiting… ' + duration( seconds ) + ( seconds >= 30 ? ' (Hostinger can take a few minutes; Redeploy in hPanel > Git forces it)' : '' );
				}

				this.verifyTimer = setTimeout( tick, Date.now() - started < 60000 ? VERIFY_EVERY : VERIFY_SLOW );
			};

			this.verifyTimer = setTimeout( tick, 1500 );
		}

		stopVerify() {
			clearTimeout( this.verifyTimer );
			this.verifyTimer = null;
		}

		// ---- Nothing new to send: what is where, promote, history ----

		renderStatus() {
			const review = this.review;
			const pipe = review.pipeline;
			const parts = [ this.pipelineLine() ];

			if ( this.steps ) {
				parts.push( this.steps.list );
			}

			if ( this.result ) {
				const card = el( 'div', 'ds-deploy__result' + ( this.result.arrived ? ' is-ok' : '' ) );
				const line = el( 'p', '' );
				const view = this.btn( '↗ View staging site', 'ds-btn--primary', () => window.open( pipe.staging.url + '/', '_blank', 'noopener' ) );
				const copy = this.btn( 'Copy commit', '', () => navigator.clipboard && navigator.clipboard.writeText( this.result.short ) );
				const row = el( 'div', 'ds-deploy__row' );

				line.append( el( 'strong', '', this.result.arrived ? 'On staging' : 'Sent' ), document.createTextNode( ' · ' + this.result.subject ) );
				row.append( view, copy );
				card.append( line, row );
				parts.push( card );
				this.setPill( this.result.arrived ? 'Done' : 'Waiting for Hostinger', this.result.arrived ? 'is-ok' : '' );
			} else {
				parts.push( el( 'p', 'ds-deploy__note', 'Nothing new to send: staging has everything on this laptop.' ) );
				this.setPill( 'Up to date', 'is-ok' );
				this.siteCheck( 'staging', parts[ 0 ] );
			}

			parts.push( this.liveBox() );

			if ( pipe.history.length ) {
				parts.push( this.historyBox() );
			}

			this.body.replaceChildren( ...parts );
			this.foot.replaceChildren( this.btn( 'Close', '', () => this.close() ) );
		}

		// Adds "on the site" / "site shows another version" to the pipeline line.
		async siteCheck( target, line ) {
			try {
				const check = await ds.Api.deployCheck( target );
				const mark = el( 'span', 'ds-deploy__seen ' + ( check.match ? 'is-ok' : 'is-bad' ) );

				mark.textContent = check.match ? '✓ on the site' : ( check.reached ? 'site shows another version' : check.error );
				line.firstChild.append( mark );
			} catch ( error ) {
				// Leave the line as it is.
			}
		}

		liveBox() {
			const pipe = this.review.pipeline;
			const box = el( 'div', 'ds-deploy__live' );

			box.append( el( 'strong', '', 'Send this version to the live site' ) );

			if ( ! pipe.live.on ) {
				box.append( el( 'p', 'ds-deploy__note', 'Live is not set up. Set it up in Settings > Deploy once Hostinger has a live connection.' ) );
				return box;
			}

			if ( pipe.live.exists && ! pipe.live.behind ) {
				box.append( el( 'p', 'ds-deploy__note', 'Live already has the version on staging.' ) );
				return box;
			}

			box.append( el( 'p', 'ds-deploy__note', 'Moves branch live to ' + pipe.staging.sha + '. Only after you checked staging. Take a Hostinger backup first.' ) );

			const row = el( 'div', 'ds-deploy__row' );
			const start = this.btn( 'Promote to live…', 'ds-btn--danger', () => {
				const input = document.createElement( 'input' );
				const go = this.btn( 'Send to live', 'ds-btn--danger', () => this.promote( input.value.trim(), go ) );

				input.className = 'ds-deploy__confirm';
				input.placeholder = 'type live';
				go.disabled = true;
				input.addEventListener( 'input', () => {
					go.disabled = input.value.trim() !== 'live';
				} );
				row.replaceChildren( input, go );
				input.focus();
			} );

			row.append( start, el( 'span', 'ds-deploy__note', 'asks you to type live' ) );
			box.append( row );
			return box;
		}

		async promote( confirm, button ) {
			button.disabled = true;
			this.busy = true;
			this.setPill( 'Sending to live…', '' );

			try {
				const result = await ds.Api.deployPromote( confirm );

				this.busy = false;
				this.review.pipeline = await ds.Api.deployPipeline();
				this.renderStatus();

				const steps = el( 'ul', 'ds-deploy__steps' );
				const line = el( 'li', 'is-busy' );

				line.append( el( 'span', 'ds-deploy__mark' ), el( 'span', 'ds-deploy__steptext', 'Live moved to ' + result.short + '. Hostinger updates the live site' ), el( 'span', 'ds-deploy__meta' ) );
				steps.append( line );
				this.liveLine = line;
				this.body.querySelector( '.ds-deploy__live' ).append( steps );
				this.setPill( 'Waiting for live', '' );

				const check = await ds.Api.deployCheck( 'live' );

				this.verify( 'live', check.expected );
			} catch ( error ) {
				this.busy = false;
				button.disabled = false;
				this.setPill( 'Live not changed', 'is-bad' );
				this.body.querySelector( '.ds-deploy__live' ).append( el( 'p', 'ds-deploy__error', error.message || 'Could not promote.' ) );
			}
		}

		historyBox() {
			const pipe = this.review.pipeline;
			const box = this.box( 'Recent deploys', '' );

			pipe.history.forEach( ( item, index ) => {
				const row = el( 'div', 'ds-deploy__hist' );
				const where = el( 'span', 'ds-deploy__where' );

				row.append( el( 'span', 'ds-deploy__path', item.subject ), el( 'span', 'ds-deploy__meta', ago( item.time ) ) );

				if ( item.staging ) {
					where.append( el( 'span', 'ds-deploy__tag', 'staging' ) );
				}

				if ( item.live && ( index === 0 || ! pipe.history[ index - 1 ].live ) ) {
					where.append( el( 'span', 'ds-deploy__tag is-live', 'live' ) );
				}

				row.append( where );

				if ( item.staging ) {
					const back = el( 'button', 'ds-deploy__link', 'go back' );

					back.type = 'button';
					back.title = 'Undo this deploy with a new commit, then deploy that to staging';
					back.addEventListener( 'click', () => this.goBack( item ) );
					row.append( back );
				}

				box.append( row );
			} );

			box.append( el( 'p', 'ds-deploy__note', '"Go back" adds a new commit that undoes the newest deploy, then deploys it to staging. History is never rewritten; live changes only when you promote.' ) );
			return box;
		}

		// ---- Bits ----

		btn( text, variant, onClick ) {
			const button = el( 'button', 'ds-btn ' + variant, text );

			button.type = 'button';
			button.addEventListener( 'click', onClick );
			return button;
		}

		setPill( text, state ) {
			this.pill.textContent = text;
			this.pill.className = 'ds-deploy__pill ' + state;
		}
	}

	ds.DeployPanel = DeployPanel;
} )( window.DeskStudio );
