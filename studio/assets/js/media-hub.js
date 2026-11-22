( function ( ds ) {
	'use strict';

	const el = ( ...args ) => ds.FieldEditor.el( ...args );

	// Content hub > Media: every image, what it weighs (original vs what the site serves), the
	// sizes WordPress made, its alt text and where it is used. Converting is the Runtime plugin's
	// job (so the live site converts its own uploads); this view shows it and starts it.
	//
	// Left: filters with counts. Middle: a summary strip and a grid of cards. Right: the selected
	// image's details, always shown (like the Content tab).
	class MediaHub {
		// Uploads become WebP by themselves, so the checks are about what is left to do by hand.
		// "Not WebP yet" shows only when it has images (optional: true). Another quality shows on
		// the cards (q82) and in the notice above them, not as a filter.
		static FILTERS = [
			[ 'all', 'All images', () => true ],
			[ 'noalt', 'No alt text', ( image ) => ! image.alt.trim() ],
			[ 'unused', 'Not used', ( image ) => ! image.used.length ],
			[ 'legacy', 'Not WebP yet', ( image ) => MediaHub.legacy( image ), true ],
		];

		// A PNG or JPEG that has not become WebP yet (uploaded before; it converts in the background).
		// Not one that was kept as its original on purpose (its WebP came out bigger).
		static legacy( image ) {
			return ! image.webp && ! image.kept && /image\/(png|jpeg)/.test( image.mime );
		}

		static QUALITIES = [
			{ value: '60', label: '60 · smallest files' },
			{ value: '70', label: '70 · small' },
			{ value: '82', label: '82 · balanced (default)' },
			{ value: '90', label: '90 · sharpest' },
		];

		static size( bytes ) {
			if ( bytes < 1024 ) {
				return bytes + ' B';
			}

			return bytes < 1048576 ? ( bytes / 1024 ).toFixed( bytes < 10240 ? 1 : 0 ) + ' KB' : ( bytes / 1048576 ).toFixed( 1 ) + ' MB';
		}

		static saving( image ) {
			return image.original > image.served ? Math.round( ( 1 - image.served / image.original ) * 100 ) : 0;
		}

		static format( mime ) {
			return ( mime.split( '/' )[ 1 ] || '?' ).replace( 'jpeg', 'jpg' ).toUpperCase();
		}

		// onFiles( paths ): a rename rewrote these theme files (Studio refreshes panes and canvas).
		constructor( { onFiles } = {} ) {
			this.onFiles = onFiles || ( () => {} );
			this.uploads = []; // files on their way: { name, size, preview, state, progress, id, thumb, error }
			this.images = [];
			this.filter = 'all';
			this.selected = null;
			this.quality = 82;
			this.canConvert = false;
			this.toMove = 0; // older uploads not in uploads/desk/ yet
			this.results = {}; // id -> what the last convert did ("Re-made at 90: 19 KB -> 26 KB")
			this.picked = new Set(); // ids ticked for a bulk action
			this.anchor = null; // the last ticked id (shift-click ticks the range from it)
			this.loaded = false;
			this.busy = '';
			this.choosing = null; // { onUse(image), onCancel() } while an image is being picked for the page
		}

		// Opening Media starts with no image selected.
		reset() {
			this.selected = null;
		}

		// Picking mode: the Selected panel's "Choose image" opens Media to pick one.
		// onUse({ id, url, alt }) or onCancel() ends it.
		choose( handlers ) {
			this.choosing = handlers;
			this.picked.clear();
		}

		use( image ) {
			const choosing = this.choosing;

			this.choosing = null;

			if ( choosing ) {
				choosing.onUse( { id: image.id, url: image.url, alt: image.alt || '' } );
			}
		}

		cancelChoosing() {
			const choosing = this.choosing;

			this.choosing = null;

			if ( choosing ) {
				choosing.onCancel();
			}
		}

		async load() {
			const data = await ds.Api.media();

			this.images = data.images;
			this.quality = data.quality;
			this.canConvert = data.canConvert;
			this.toMove = data.toMove || 0;
			this.loaded = true;

			// Nothing is opened by itself (Victor): the details wait for a click.
			if ( ! this.find( this.selected ) ) {
				this.selected = null;
			}

			this.picked = new Set( [ ...this.picked ].filter( ( id ) => this.find( id ) ) );
		}

		find( id ) {
			return this.images.find( ( image ) => image.id === id ) || null;
		}

		// Made as WebP at a quality other than the current setting (a quality change has not reached it).
		stale( image ) {
			return image.converted && image.quality > 0 && image.quality !== this.quality;
		}

		count( id ) {
			const test = MediaHub.FILTERS.find( ( filter ) => filter[ 0 ] === id )[ 2 ];
			return this.images.filter( ( image ) => test( image, this ) ).length;
		}

		shown() {
			const test = MediaHub.FILTERS.find( ( filter ) => filter[ 0 ] === this.filter )[ 2 ];
			return this.images.filter( ( image ) => test( image, this ) );
		}

		// ---- Left: filters ----

		navNodes( onPick ) {
			const head = el( 'div', 'ds-view__navhead' );

			head.append( el( 'span', '', 'Images' ) );

			return [
				head,
				...MediaHub.FILTERS.filter( ( [ id, , , optional ] ) => ! optional || this.count( id ) || this.filter === id ).map( ( [ id, label ] ) => {
					const item = el( 'button', 'ds-item ds-media__filter' + ( this.filter === id ? ' is-active' : '' ) );
					const count = this.count( id );

					item.type = 'button';
					item.append( el( 'span', '', label ), el( 'span', 'ds-media__count' + ( id !== 'all' && count ? ' is-warn' : '' ), String( count ) ) );
					item.addEventListener( 'click', () => {
						this.filter = id;
						onPick();
					} );
					return item;
				} ),
				el( 'p', 'ds-note', 'Uploads become WebP by themselves, at the quality set above the images. Alt text and unused images are the checks left to you.' ),
			];
		}

		// ---- Middle and right ----

		render( main, rerender ) {
			this.rerender = rerender;

			if ( ! this.loaded ) {
				main.replaceChildren( el( 'p', 'ds-note', 'Loading' ) );
				main.firstChild.append( ds.Dots.make() );
				return;
			}

			const head = el( 'header', 'ds-hub__head ds-hub__head--wide' );
			const title = el( 'div', 'ds-hub__title' );
			const upload = el( 'button', 'ds-btn ds-btn--primary', '+ Upload' );

			title.append( el( 'span', 'dashicons dashicons-format-image' ), el( 'span', '', 'Media' ) );
			upload.type = 'button';
			upload.title = 'Pick images to upload (or drop them anywhere here)';
			upload.addEventListener( 'click', () => this.pickFiles() );
			head.append( title, this.qualityPicker(), upload );

			const split = el( 'div', 'ds-hub__split has-editor' );
			const left = el( 'section', 'ds-media__left' );
			const panel = el( 'aside', 'ds-itemed ds-media__panel' );

			left.append( this.summary(), this.grid() );
			split.append( left, panel );
			main.replaceChildren( ...( this.choosing ? [ this.chooseBar() ] : [] ), head, split, el( 'div', 'ds-media__drop', 'Drop images to upload' ) );
			this.dropZone( main );
			this.details( panel );
		}

		// Picking mode: what is going on, and a way out.
		chooseBar() {
			const bar = el( 'div', 'ds-media__choosebar' );
			const cancel = el( 'button', 'ds-btn', 'Cancel' );

			cancel.type = 'button';
			cancel.addEventListener( 'click', () => this.cancelChoosing() );
			bar.append( el( 'span', '', 'Choose an image for the page: click one, then "Use this image" (or double-click it). Upload a new one with + Upload.' ), cancel );
			return bar;
		}

		async reload() {
			await this.load();
			this.rerender();
		}

		// "8 images · originals 4.2 MB → served 0.6 MB · 86% lighter", and what is left to do.
		summary() {
			const box = el( 'div', 'ds-media__summary' );
			const original = this.images.reduce( ( sum, image ) => sum + image.original, 0 );
			const served = this.images.reduce( ( sum, image ) => sum + image.served, 0 );
			const todo = this.images.filter( ( image ) => MediaHub.legacy( image ) );
			const stat = ( value, label ) => {
				const item = el( 'div', 'ds-media__stat' );
				item.append( el( 'strong', '', value ), el( 'span', '', label ) );
				return item;
			};

			box.append(
				stat( String( this.images.length ), this.images.length === 1 ? 'image' : 'images' ),
				stat( MediaHub.size( original ), 'originals' ),
				stat( MediaHub.size( served ), 'served' ),
				stat( original ? Math.round( ( 1 - served / original ) * 100 ) + '%' : '0%', 'lighter' )
			);

			if ( todo.length && this.canConvert ) {
				const button = el( 'button', 'ds-btn ds-btn--primary ds-media__convertall', this.busy || 'Convert ' + todo.length + ' older to WebP' );

				button.title = 'Uploaded before WebP was on. They also convert by themselves, a few at a time, while you use the WordPress dashboard.';

				button.type = 'button';
				button.disabled = Boolean( this.busy );
				button.addEventListener( 'click', () => this.convert( todo.map( ( image ) => image.id ), false ) );
				box.append( button );
			}

			if ( this.toMove ) {
				const move = el( 'button', 'ds-btn ds-media__convertall', this.busy || 'Move ' + this.toMove + ' to uploads/desk' );

				move.title = 'Older uploads sit in WordPress\'s own folders (uploads/2026/11). Moved into Studio\'s folder, a deploy never writes over images uploaded on the server. Every page, part and field that uses them is updated.';
				move.type = 'button';
				move.disabled = Boolean( this.busy );
				move.addEventListener( 'click', () => this.moveAll() );
				box.append( move );
			}

			return box;
		}

		qualityPicker() {
			const wrap = el( 'label', 'ds-media__quality' );
			const picker = new ds.Dropdown( {
				className: 'ds-media__qualitydd',
				options: MediaHub.QUALITIES,
				value: String( this.quality ),
				onChange: async ( value ) => {
					try {
						const saved = await ds.Api.mediaQuality( Number( value ) );

						this.quality = saved.quality;
						this.rerender();
					} catch ( error ) {
						window.alert( error.message || 'Could not save the quality.' );
					}
				},
			} );

			wrap.title = 'How much WebP compresses. Lower = smaller files, a little softer. New uploads use it at once; existing images when you re-make them (always from their original). Saved for the live site too (settings.json).';
			wrap.append( el( 'span', '', 'WebP quality' ), picker.el );
			return wrap;
		}

		grid() {
			const images = this.shown();
			const box = el( 'div', 'ds-media__grid' );

			if ( ! this.images.length && ! this.uploads.length ) {
				box.append( el( 'p', 'ds-media__empty', 'No images yet. Drop images here, or press "+ Upload": they become WebP as they arrive.' ) );
				return box;
			}

			if ( ! images.length && ! this.uploads.length ) {
				box.append( el( 'p', 'ds-media__empty', 'Nothing here: every image passes this check.' ) );
				return box;
			}

			const cards = el( 'div', 'ds-media__cards' + ( this.picked.size ? ' is-picking' : '' ) );

			this.uploads.forEach( ( upload ) => cards.append( this.uploadCard( upload ) ) );
			images.forEach( ( image ) => cards.append( this.card( image, images ) ) );

			if ( this.picked.size ) {
				box.append( this.selectionBar( images ) );
			}

			box.append( cards );
			return box;
		}

		// ---- Uploading: Studio's own uploader ----
		// One file at a time (Local's PHP crashed when ImageMagick made two big images at once), in
		// its own lane, so the rest of Studio's requests are not held up. Photos larger than
		// WordPress's 2560 px limit are shrunk in the browser first: a far smaller upload, and far
		// less work (and memory) for the server. The card shows each step in place, without
		// redrawing the whole grid.

		pickFiles() {
			const input = document.createElement( 'input' );

			input.type = 'file';
			input.multiple = true;
			input.accept = 'image/*';
			input.addEventListener( 'change', () => this.upload( [ ...input.files ] ) );
			input.click();
		}

		// The whole Media area takes drops (bound once; the overlay covers what is on screen).
		dropZone( main ) {
			if ( this.zone === main ) {
				return;
			}

			this.zone = main;

			const hasFiles = ( event ) => event.dataTransfer && [ ...event.dataTransfer.types ].includes( 'Files' );
			const shown = () => Boolean( main.querySelector( '.ds-media__left' ) );
			const overlay = () => main.querySelector( '.ds-media__drop' );

			main.addEventListener( 'dragover', ( event ) => {
				if ( ! hasFiles( event ) || ! shown() ) {
					return;
				}

				event.preventDefault();
				event.dataTransfer.dropEffect = 'copy';

				const box = main.getBoundingClientRect();
				const drop = overlay();

				Object.assign( drop.style, { top: box.top + 'px', left: box.left + 'px', width: box.width + 'px', height: box.height + 'px' } );
				drop.classList.add( 'is-on' );
			} );
			main.addEventListener( 'dragleave', ( event ) => {
				if ( overlay() && ! main.contains( event.relatedTarget ) ) {
					overlay().classList.remove( 'is-on' );
				}
			} );
			main.addEventListener( 'drop', ( event ) => {
				if ( ! hasFiles( event ) || ! shown() ) {
					return;
				}

				event.preventDefault();
				overlay().classList.remove( 'is-on' );
				this.upload( [ ...event.dataTransfer.files ] );
			} );
		}

		upload( files ) {
			const images = files.filter( ( file ) => /^image\//.test( file.type ) );
			const skipped = files.length - images.length;

			if ( skipped ) {
				window.alert( skipped === 1 ? '1 file is not an image and was left out.' : skipped + ' files are not images and were left out.' );
			}

			if ( ! images.length ) {
				return;
			}

			this.uploads.unshift(
				...images.map( ( file ) => ( {
					name: file.name,
					size: file.size,
					preview: URL.createObjectURL( file ),
					state: 'waiting',
					progress: 0,
					file,
				} ) )
			);
			this.rerender();
			this.drain();
		}

		// Sends the waiting files one by one; then one list reload, and the last one is selected.
		async drain() {
			if ( this.draining ) {
				return;
			}

			this.draining = true;

			let entry;
			let last = null;

			while ( ( entry = this.uploads.find( ( upload ) => upload.state === 'waiting' ) ) ) {
				await this.send( entry );

				if ( entry.state === 'done' ) {
					last = entry.id;
				}
			}

			this.draining = false;

			try {
				await this.load();
			} catch ( error ) {
				// The cards keep what they know.
			}

			this.uploads.filter( ( upload ) => upload.state === 'done' ).forEach( ( upload ) => URL.revokeObjectURL( upload.preview ) );
			this.uploads = this.uploads.filter( ( upload ) => upload.state !== 'done' );

			if ( last && this.find( last ) ) {
				this.selected = last;
			}

			this.rerender();
		}

		async send( entry ) {
			this.step( entry, 'preparing' );

			let file = entry.file;

			try {
				file = await MediaHub.shrink( entry.file );
			} catch ( error ) {
				// Send it as it is.
			}

			this.step( entry, 'uploading' );

			const result = await MediaHub.post( file, entry.name, ( sent ) => {
				entry.progress = sent;
				this.step( entry, sent < 1 ? 'uploading' : 'processing' );
			} );

			if ( result.id ) {
				entry.id = result.id;
				entry.thumb = result.thumb;
				this.step( entry, 'done' );
			} else {
				entry.error = result.error;
				this.step( entry, 'failed' );
			}
		}

		// Shrinks a JPEG or PNG wider or taller than 2560 px (what WordPress would serve at most).
		static async shrink( file ) {
			const LIMIT = 2560;

			if ( ! /^image\/(jpeg|png)$/.test( file.type ) || ! window.createImageBitmap ) {
				return file;
			}

			const bitmap = await window.createImageBitmap( file );
			const long = Math.max( bitmap.width, bitmap.height );

			if ( long <= LIMIT ) {
				bitmap.close();
				return file;
			}

			const scale = LIMIT / long;
			const canvas = document.createElement( 'canvas' );

			canvas.width = Math.round( bitmap.width * scale );
			canvas.height = Math.round( bitmap.height * scale );

			const context = canvas.getContext( '2d' );

			context.imageSmoothingQuality = 'high';
			context.drawImage( bitmap, 0, 0, canvas.width, canvas.height );
			bitmap.close();

			const blob = await new Promise( ( resolve ) => canvas.toBlob( resolve, file.type, file.type === 'image/jpeg' ? 0.92 : undefined ) );

			return blob ? new window.File( [ blob ], file.name, { type: file.type } ) : file;
		}

		// WordPress's own media upload, with upload progress (fetch has none).
		// Resolves { id, thumb } or { error }.
		static post( file, name, onProgress ) {
			const config = window.DeskStudioConfig || {};
			const nonce = ( wp.apiFetch.nonceMiddleware && wp.apiFetch.nonceMiddleware.nonce ) || config.restNonce;

			return new Promise( ( resolve ) => {
				const xhr = new window.XMLHttpRequest();
				const body = new window.FormData();

				body.append( 'file', file, name );
				xhr.open( 'POST', config.restUrl + 'wp/v2/media' );
				xhr.setRequestHeader( 'X-WP-Nonce', nonce );
				xhr.upload.addEventListener( 'progress', ( event ) => event.lengthComputable && onProgress( event.loaded / event.total ) );
				xhr.upload.addEventListener( 'load', () => onProgress( 1 ) );
				xhr.addEventListener( 'error', () => resolve( { error: 'The upload was cut off. Try again.' } ) );
				xhr.addEventListener( 'load', () => {
					let data = null;

					try {
						data = JSON.parse( xhr.responseText );
					} catch ( error ) {
						data = null;
					}

					if ( xhr.status >= 200 && xhr.status < 300 && data && data.id ) {
						const sizes = ( data.media_details && data.media_details.sizes ) || {};
						const thumb = ( sizes.medium || sizes.thumbnail || {} ).source_url || data.source_url;

						resolve( { id: data.id, thumb } );
					} else if ( data && data.message ) {
						resolve( { error: data.message.replace( /<[^>]+>/g, '' ) } );
					} else {
						resolve( { error: 'The server stopped while making the sizes (' + ( xhr.status || 'no answer' ) + '). Try again.' } );
					}
				} );
				xhr.send( body );
			} );
		}

		// Updates one card in place (no full redraw while files upload).
		step( entry, state ) {
			entry.state = state;
			this.paintUpload( entry );
		}

		uploadCard( entry ) {
			if ( ! entry.el ) {
				entry.el = el( 'div', 'ds-media__card is-uploading' );
				entry.img = el( 'img' );
				entry.img.alt = '';
				entry.img.src = entry.preview;
				entry.bar = el( 'span', 'ds-media__progress' );
				entry.line = el( 'span', 'ds-media__line' );

				const thumb = el( 'div', 'ds-media__thumb' );

				thumb.append( entry.img, entry.bar );
				entry.el.append( thumb, el( 'span', 'ds-media__name', entry.name ), entry.line );
			}

			this.paintUpload( entry );
			return entry.el;
		}

		paintUpload( entry ) {
			if ( ! entry.el ) {
				return;
			}

			const labels = {
				waiting: 'Waiting',
				preparing: 'Preparing',
				uploading: 'Uploading ' + Math.round( entry.progress * 100 ) + '%',
				processing: 'Making WebP sizes',
				done: 'Done',
			};

			entry.el.classList.toggle( 'is-failed', entry.state === 'failed' );
			entry.el.classList.toggle( 'is-done', entry.state === 'done' );
			entry.bar.style.width = ( entry.state === 'uploading' ? Math.round( entry.progress * 100 ) : entry.state === 'waiting' || entry.state === 'preparing' ? 0 : 100 ) + '%';

			if ( entry.thumb && entry.img.src !== entry.thumb ) {
				entry.img.src = entry.thumb;
			}

			if ( entry.state === 'failed' ) {
				const retry = el( 'button', 'ds-media__dismiss', 'Try again' );
				const dismiss = el( 'button', 'ds-media__dismiss', 'Dismiss' );

				retry.type = 'button';
				dismiss.type = 'button';
				retry.addEventListener( 'click', () => {
					entry.error = '';
					entry.progress = 0;
					this.step( entry, 'waiting' );
					this.drain();
				} );
				dismiss.addEventListener( 'click', () => {
					URL.revokeObjectURL( entry.preview );
					this.uploads = this.uploads.filter( ( other ) => other !== entry );
					this.rerender();
				} );
				entry.line.replaceChildren( Object.assign( el( 'span', 'ds-media__failed', entry.error ), { title: entry.error } ), retry, dismiss );
				return;
			}

			// The status line and its dots are made once, so the dots keep their rhythm while the
			// percentage changes.
			if ( ! entry.status || entry.status.parentNode !== entry.line ) {
				entry.status = el( 'span', 'ds-media__weight' );
				entry.dots = ds.Dots.make();
				entry.line.replaceChildren( entry.status, entry.dots );
			}

			entry.status.textContent = labels[ entry.state ];
			entry.dots.hidden = entry.state === 'done';
		}

		card( image, shown ) {
			const picked = this.picked.has( image.id );
			const card = el( 'div', 'ds-media__card' + ( image.id === this.selected ? ' is-active' : '' ) + ( picked ? ' is-picked' : '' ) );
			const thumb = el( 'div', 'ds-media__thumb' );
			const tick = el( 'button', 'ds-media__tick' );

			tick.type = 'button';
			tick.setAttribute( 'role', 'checkbox' );
			tick.setAttribute( 'aria-checked', String( picked ) );
			tick.setAttribute( 'aria-label', 'Select ' + image.file );
			tick.title = 'Select (Shift-click: a range)';
			tick.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
			tick.addEventListener( 'click', ( event ) => {
				event.stopPropagation();
				this.tick( image.id, shown, event.shiftKey );
			} );
			const img = el( 'img' );
			const name = el( 'span', 'ds-media__name', image.file );
			const line = el( 'span', 'ds-media__line' );
			const saving = MediaHub.saving( image );

			card.tabIndex = 0;
			card.setAttribute( 'role', 'button' );
			img.src = image.thumb;
			img.alt = '';
			img.loading = 'lazy';
			thumb.append( img, tick );

			line.append(
				Object.assign( el( 'span', 'ds-media__badge' + ( image.webp || image.kept ? ' is-good' : ' is-warn' ), MediaHub.format( image.mime ) ), {
					title: image.kept ? 'Kept as ' + MediaHub.format( image.mime ) + ': smaller than its WebP' : '',
				} ),
				el( 'span', 'ds-media__weight', MediaHub.size( image.served ) )
			);

			if ( saving ) {
				line.append( el( 'span', 'ds-media__saving', '−' + saving + '%' ) );
			}

			// The quality it was made at, always; highlighted when the setting is now another one.
			if ( image.quality ) {
				line.append( Object.assign( el( 'span', 'ds-media__q' + ( this.stale( image ) ? ' is-other' : '' ), 'q' + image.quality ), {
					title: 'Made at quality ' + image.quality + ( this.stale( image ) ? ' (the setting is now ' + this.quality + ': re-make it from its details)' : '' ),
				} ) );
			}

			const flags = el( 'span', 'ds-media__flags' );

			if ( ! image.alt.trim() ) {
				flags.append( Object.assign( el( 'span', 'ds-media__flag', 'alt' ), { title: 'No alt text in the Media Library' } ) );
			}

			if ( ! image.used.length ) {
				flags.append( Object.assign( el( 'span', 'ds-media__flag is-dim', 'unused' ), { title: 'Not used anywhere' } ) );
			}


			card.append( thumb, name, line, flags );
			card.title = image.file + ' · ' + image.width + ' × ' + image.height;
			card.addEventListener( 'click', ( event ) => {
				// While ticking, a click (or shift-click) on a card ticks it too.
				if ( this.picked.size || event.shiftKey ) {
					this.tick( image.id, shown, event.shiftKey );
					return;
				}

				this.selected = image.id;
				this.rerender();
			} );
			card.addEventListener( 'dblclick', () => {
				if ( this.choosing ) {
					this.use( image );
				}
			} );
			card.addEventListener( 'keydown', ( event ) => {
				if ( event.key === 'Enter' && this.choosing && this.selected === image.id ) {
					event.preventDefault();
					this.use( image );
				} else if ( event.key === 'Enter' || event.key === ' ' ) {
					event.preventDefault();
					card.click();
				}
			} );
			return card;
		}

		// Ticks or unticks one image; shift = every image between the last ticked one and this one.
		tick( id, shown, range ) {
			const ids = shown.map( ( image ) => image.id );

			if ( range && this.anchor !== null && ids.includes( this.anchor ) ) {
				const [ from, to ] = [ ids.indexOf( this.anchor ), ids.indexOf( id ) ].sort( ( a, b ) => a - b );

				ids.slice( from, to + 1 ).forEach( ( each ) => this.picked.add( each ) );
			} else if ( this.picked.has( id ) ) {
				this.picked.delete( id );
			} else {
				this.picked.add( id );
			}

			this.anchor = id;
			this.rerender();
		}

		// Shown while images are ticked: how many, quick picks, and Delete (unused ones only).
		selectionBar( shown ) {
			const bar = el( 'div', 'ds-media__selbar' );
			const picked = this.images.filter( ( image ) => this.picked.has( image.id ) );
			const unused = picked.filter( ( image ) => ! image.used.length );
			const used = picked.length - unused.length;
			const button = ( label, cls, run ) => {
				const b = el( 'button', cls, label );
				b.type = 'button';
				b.addEventListener( 'click', run );
				return b;
			};
			const info = el( 'span', 'ds-media__selinfo' );

			info.append( el( 'strong', '', picked.length + ' selected' ) );

			if ( used ) {
				info.append( el( 'span', 'ds-media__selkept', used + ' in use, will be kept' ) );
			}

			const allUnused = shown.filter( ( image ) => ! image.used.length );
			const remove = button( unused.length ? 'Delete ' + unused.length : 'Nothing to delete', 'ds-btn ds-btn--danger', () => this.removeMany( unused ) );

			remove.disabled = ! unused.length || Boolean( this.busy );
			bar.append(
				info,
				el( 'span', 'ds-media__selspace' ),
				...( allUnused.length && allUnused.some( ( image ) => ! this.picked.has( image.id ) ) ? [ button( 'Select all unused', 'ds-btn ds-btn--ghost', () => {
					allUnused.forEach( ( image ) => this.picked.add( image.id ) );
					this.rerender();
				} ) ] : [] ),
				button( 'Clear', 'ds-btn ds-btn--ghost', () => {
					this.picked.clear();
					this.rerender();
				} ),
				remove
			);
			return bar;
		}

		// ---- The selected image ----

		details( panel ) {
			const image = this.find( this.selected );

			if ( ! image ) {
				panel.append( el( 'header', 'ds-itemed__head', '' ), el( 'p', 'ds-note', this.choosing ? 'Click an image, then "Use this image" here (or double-click it).' : 'Click an image to see what it weighs and where it is used.' ) );
				return;
			}

			const head = el( 'header', 'ds-itemed__head' );
			const actions = el( 'div', 'ds-itemed__actions' );
			const body = el( 'div', 'ds-itemed__body ds-media__body' );

			head.append( this.nameField( image ), actions );

			if ( this.choosing ) {
				const useIt = el( 'button', 'ds-btn ds-btn--primary', 'Use this image' );

				useIt.type = 'button';
				useIt.addEventListener( 'click', () => this.use( image ) );
				actions.append( useIt );
			}

			// A button only when it would change something: not WebP yet, or made at another quality.
			if ( this.canConvert && ( MediaHub.legacy( image ) || this.stale( image ) ) ) {
				const convert = el( 'button', 'ds-btn ds-btn--primary', MediaHub.legacy( image ) ? 'Convert to WebP' : 'Re-make at quality ' + this.quality );

				convert.type = 'button';
				convert.disabled = Boolean( this.busy );
				convert.title = MediaHub.legacy( image ) ? 'Write it and its sizes as WebP (the original is kept)' : 'Make the WebP files again from the original ' + image.originalFile + ', at quality ' + this.quality;
				convert.addEventListener( 'click', () => this.convert( [ image.id ], ! MediaHub.legacy( image ) ) );
				actions.append( convert );
			}

			const preview = el( 'div', 'ds-media__preview' );
			const img = el( 'img' );

			img.src = image.url;
			img.alt = image.alt;
			preview.style.aspectRatio = image.width && image.height ? image.width + ' / ' + image.height : '';
			preview.append( img );

			const facts = [ image.width + ' × ' + image.height, MediaHub.format( image.mime ) ];

			if ( image.quality ) {
				facts.push( 'quality ' + image.quality + ( image.quality === this.quality ? ' (current)' : '' ) );
			}

			if ( image.kept ) {
				facts.push( 'kept as ' + MediaHub.format( image.mime ) + ': smaller than WebP' );
			}

			facts.push( 'uploaded ' + image.date );

			body.append(
				preview,
				el( 'p', 'ds-media__facts', facts.join( ' · ' ) ),
				...( this.results[ image.id ] ? [ el( 'p', 'ds-media__result', this.results[ image.id ] ) ] : [] ),
				this.section( 'Weight', this.weight( image ) ),
				this.section( 'Sizes WordPress made', this.sizes( image ) ),
				this.section( 'Alt text', this.altField( image ) ),
				this.section( 'Used on', this.usedOn( image ) )
			);

			const links = el( 'div', 'ds-itemed__links' );
			const edit = el( 'a', '', 'Open in Media Library ↗' );

			edit.href = image.edit;
			edit.target = '_blank';
			edit.rel = 'noopener';
			links.append( edit );
			body.append( links );

			panel.replaceChildren( head, body );
		}

		section( title, node ) {
			const box = el( 'section', 'ds-media__section' );
			box.append( el( 'h4', 'ds-media__sectiontitle', title ), node );
			return box;
		}

		// Two bars: the original upload and what the site serves.
		weight( image ) {
			const box = el( 'div', 'ds-media__bars' );
			const bar = ( label, bytes, cls ) => {
				const row = el( 'div', 'ds-media__bar ' + cls );
				const track = el( 'span', 'ds-media__track' );
				const fill = el( 'span', 'ds-media__fill' );

				fill.style.width = Math.max( 1.5, ( bytes / Math.max( image.original, image.served ) ) * 100 ) + '%';
				track.append( fill );
				row.append( el( 'span', 'ds-media__barlabel', label ), track, el( 'span', 'ds-media__barsize', MediaHub.size( bytes ) ) );
				return row;
			};

			if ( image.converted ) {
				box.append(
					bar( 'Original ' + MediaHub.format( 'x/' + image.originalFile.split( '.' ).pop() ), image.original, 'is-original' ),
					bar( 'Served WebP', image.served, 'is-served' ),
					el( 'p', 'ds-media__verdict', MediaHub.saving( image ) + '% lighter. The original is kept in the uploads folder.' )
				);
			} else {
				box.append( bar( 'Served ' + MediaHub.format( image.mime ), image.served, image.webp || image.kept ? 'is-served' : 'is-original' ) );
				box.append( el( 'p', 'ds-media__verdict', image.kept ? 'Kept as ' + MediaHub.format( image.mime ) + ': its WebP came out bigger (common for flat graphics like UI screenshots and logos), so the original is served.' : image.webp ? 'Uploaded as WebP already.' : 'Not converted yet: the site serves this file as it is.' ) );
			}

			return box;
		}

		sizes( image ) {
			const table = el( 'table', 'ds-media__sizes' );

			[ ...image.sizes, { name: 'full', width: image.width, height: image.height, bytes: image.served, mime: image.mime } ].forEach( ( size ) => {
				const tr = el( 'tr' );

				tr.append(
					el( 'td', '', size.name.replace( '_', ' ' ) ),
					el( 'td', 'ds-media__dim', size.width + ' × ' + size.height ),
					el( 'td', 'ds-media__kb', MediaHub.size( size.bytes ) )
				);
				table.append( tr );
			} );

			const box = el( 'div' );
			box.append( table, el( 'p', 'ds-props__help', 'The browser picks the smallest size that fills the space (srcset), so phones download the small ones.' ) );
			return box;
		}

		// The details title is the name: click it, type, Enter. Renaming changes the file, its sizes
		// and its original, and every template, part, page and field that uses them.
		nameField( image ) {
			const row = el( 'label', 'ds-media__namerow' );
			const input = el( 'input', 'ds-media__nameinput' );
			const ext = image.file.replace( /^.*(\.[a-z0-9]+)$/i, '$1' );
			const stem = image.file.slice( 0, image.file.length - ext.length );

			row.title = 'Rename: the file, its sizes and its original, and every template, part, page and field that uses it';

			input.type = 'text';
			input.value = stem;
			input.spellcheck = false;
			input.addEventListener( 'keydown', ( event ) => {
				if ( event.key === 'Enter' ) {
					event.preventDefault();
					input.blur();
				} else if ( event.key === 'Escape' ) {
					input.value = stem;
					input.blur();
				}
			} );
			input.addEventListener( 'change', async () => {
				const name = input.value.trim();

				if ( ! name || name === stem ) {
					input.value = stem;
					return;
				}

				input.disabled = true;
				row.append( ds.Dots.make() );

				try {
					const unsaved = Object.keys( ds.EditorPane.drafts( ( path ) => path.startsWith( 'themes/desk-theme/' ) ) );
					const result = await ds.Api.mediaRename( image.id, name, unsaved );
					const index = this.images.findIndex( ( other ) => other.id === image.id );

					if ( index > -1 && result.image ) {
						this.images[ index ] = result.image;
					}

					this.results[ image.id ] = 'Renamed to ' + result.image.file + ( result.files.length || result.posts ? ': updated ' + [ result.files.length ? result.files.length + ' theme file' + ( result.files.length === 1 ? '' : 's' ) : '', result.posts ? result.posts + ' page' + ( result.posts === 1 ? '' : 's' ) + ' or item' + ( result.posts === 1 ? '' : 's' ) : '' ].filter( Boolean ).join( ' and ' ) : '' ) + '.';

					if ( result.files.length ) {
						this.onFiles( result.files );
					}
				} catch ( error ) {
					window.alert( error.message || 'Could not rename the image.' );
				}

				this.rerender();
			} );

			row.append( input, el( 'span', 'ds-media__ext', ext ) );
			return row;
		}

		altField( image ) {
			const box = el( 'div' );
			const input = el( 'input' );

			input.type = 'text';
			input.value = image.alt;
			input.placeholder = 'What the image shows';
			input.addEventListener( 'keydown', ( event ) => {
				if ( event.key === 'Enter' ) {
					event.preventDefault();
					input.blur();
				}
			} );
			input.addEventListener( 'change', async () => {
				try {
					const saved = await ds.Api.mediaAlt( image.id, input.value );
					image.alt = saved.alt;
					this.rerender();
				} catch ( error ) {
					window.alert( error.message || 'Could not save the alt text.' );
				}
			} );

			box.append( input, el( 'p', 'ds-props__help', 'Read by screen readers and search engines. This is the image\'s default; an Image block can keep its own (set in the Selected panel).' ) );
			return box;
		}

		usedOn( image ) {
			const box = el( 'div', 'ds-media__used' );

			if ( ! image.used.length ) {
				const remove = el( 'button', 'ds-btn', 'Delete image' );

				remove.type = 'button';
				remove.addEventListener( 'click', () => this.remove( image ) );
				box.append( el( 'p', 'ds-props__help', 'Not used in a template, part, component, page, post, featured image or field.' ), remove );
				return box;
			}

			image.used.forEach( ( place ) => {
				const chip = el( 'span', 'ds-media__place' );
				chip.append( el( 'span', 'ds-media__kind', place.kind ), document.createTextNode( place.label ) );
				box.append( chip );
			} );

			return box;
		}

		// ---- Actions ----

		// A few at a time (the server converts at most 10 per request).
		async convert( ids, again ) {
			if ( this.busy || ! ids.length ) {
				return;
			}

			for ( let at = 0; at < ids.length; at += 5 ) {
				this.busy = 'Converting ' + Math.min( ids.length, at + 5 ) + ' / ' + ids.length + '…';
				this.rerender();

				try {
					const result = await ds.Api.mediaConvert( ids.slice( at, at + 5 ), again );

					result.images.forEach( ( fresh ) => {
						const index = this.images.findIndex( ( image ) => image.id === fresh.id );

						if ( index >= 0 ) {
							const before = this.images[ index ];

							this.results[ fresh.id ] = ( again ? 'Re-made at quality ' + fresh.quality : 'Converted to WebP' ) + ': ' + MediaHub.size( before.served ) + ' → ' + MediaHub.size( fresh.served ) + '.';
							this.images[ index ] = fresh;
						}
					} );
				} catch ( error ) {
					window.alert( error.message || 'Could not convert.' );
					break;
				}
			}

			this.busy = '';
			this.rerender();
		}

		// Older uploads into uploads/desk/, a batch per request, until none are left (or none move).
		async moveAll() {
			if ( this.busy || ! window.confirm( 'Move ' + this.toMove + ' older uploads into uploads/desk/? Theme files, pages and fields that use them are updated. Deploy afterwards with "also remove deleted uploads" ticked.' ) ) {
				return;
			}

			const skip = Object.keys( ds.EditorPane.drafts( ( path ) => path.startsWith( 'themes/desk-theme/' ) ) );
			const failed = [];
			const files = new Set();
			let moved = 0;

			try {
				while ( this.toMove ) {
					this.busy = 'Moving… ' + moved + ' done';
					this.rerender();

					const result = await ds.Api.mediaMove( skip );

					moved += result.moved;
					result.files.forEach( ( file ) => files.add( file ) );
					failed.push( ...result.failed );
					this.toMove = result.left;

					if ( ! result.moved ) {
						break;
					}
				}
			} catch ( error ) {
				window.alert( error.message || 'Could not move them.' );
			}

			this.busy = '';
			await this.reload();

			if ( files.size ) {
				this.onFiles( [ ...files ] );
			}

			if ( failed.length ) {
				window.alert( moved + ' moved. Not moved:\n' + failed.map( ( fail ) => '#' + fail.id + ': ' + fail.reason ).join( '\n' ) );
			}
		}

		async remove( image ) {
			if ( ! window.confirm( 'Delete "' + image.file + '" and all its sizes from the Media Library? This cannot be undone.' ) ) {
				return;
			}

			try {
				await ds.Api.mediaDelete( [ image.id ] );
				this.selected = null;
				await this.reload();
			} catch ( error ) {
				window.alert( error.message || 'Could not delete it.' );
			}
		}

		async removeMany( images ) {
			if ( ! images.length ) {
				return;
			}

			const size = MediaHub.size( images.reduce( ( sum, image ) => sum + image.original + image.served, 0 ) );
			const names = images.slice( 0, 8 ).map( ( image ) => '  ' + image.file ).join( '\n' ) + ( images.length > 8 ? '\n  … and ' + ( images.length - 8 ) + ' more' : '' );

			if ( ! window.confirm( 'Delete ' + images.length + ' unused image' + ( images.length === 1 ? '' : 's' ) + ' and all their sizes (about ' + size + ')? This cannot be undone.\n\n' + names ) ) {
				return;
			}

			this.busy = 'Deleting…';
			this.rerender();

			try {
				const result = await ds.Api.mediaDelete( images.map( ( image ) => image.id ) );

				result.deleted.forEach( ( id ) => this.picked.delete( id ) );

				if ( result.kept.length ) {
					window.alert( result.kept.length + ' kept:\n' + result.kept.map( ( item ) => '  ' + ( this.find( item.id ) || { file: item.id } ).file + ' (' + item.reason + ')' ).join( '\n' ) );
				}
			} catch ( error ) {
				window.alert( error.message || 'Could not delete them.' );
			}

			this.busy = '';
			await this.reload();
		}
	}

	ds.MediaHub = MediaHub;
} )( window.DeskStudio );
