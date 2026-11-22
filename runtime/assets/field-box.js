/**
 * The fields of a content type in Gutenberg: a grid under the post (WordPress's meta box area).
 * window.deskFieldBox = [ { key, label, type, help, required, maxLength, min, max, choices, width } ]
 *
 * Values live in Gutenberg's store (the post's meta), so they save with the post, Undo covers
 * them, and blocks bound to a field update while you type. The box has no form inputs of its own
 * for WordPress to post, on purpose.
 */
( function ( wp, fields ) {
	'use strict';

	const el = wp.element.createElement;
	const { useSelect } = wp.data;
	const { useEntityProp } = wp.coreData;
	const { MediaUpload, MediaUploadCheck } = wp.blockEditor;
	const { Button, FormToggle } = wp.components;

	// Width in a 12-column grid. Studio's setting first, else one that suits the type.
	const SPAN = { full: 12, half: 6, third: 4, quarter: 3 };
	const AUTO = { textarea: 12, image: 6, toggle: 3 };

	function span( field ) {
		return SPAN[ field.width ] || AUTO[ field.type ] || 4;
	}

	function input( field, value, set ) {
		const id = 'desk-field-' + field.key;
		const common = { id, className: 'desk-fields__input', 'aria-required': field.required ? 'true' : undefined };

		switch ( field.type ) {
			case 'textarea':
				return el( 'textarea', { ...common, rows: 3, value: value || '', maxLength: field.maxLength || undefined, onChange: ( e ) => set( e.target.value ) } );

			case 'number':
				return el( 'input', {
					...common,
					type: 'number',
					value: value === null || value === undefined ? '' : value,
					min: field.min ?? undefined,
					max: field.max ?? undefined,
					onChange: ( e ) => set( e.target.value === '' ? null : Number( e.target.value ) ),
				} );

			case 'select':
				return el(
					'select',
					{ ...common, value: value || '', onChange: ( e ) => set( e.target.value ) },
					el( 'option', { value: '' }, '—' ),
					field.choices.map( ( choice ) => el( 'option', { key: choice, value: choice }, choice ) )
				);

			case 'toggle':
				return el(
					'label',
					{ className: 'desk-fields__toggle', htmlFor: id },
					el( FormToggle, { id, checked: Boolean( value ), onChange: () => set( ! value ) } ),
					el( 'span', null, value ? 'Yes' : 'No' )
				);

			case 'date':
				return el( 'input', { ...common, type: 'date', value: value || '', onChange: ( e ) => set( e.target.value ) } );

			case 'url':
				return el(
					'div',
					{ className: 'desk-fields__with-icon' },
					el( 'span', { className: 'dashicons dashicons-admin-site-alt3', 'aria-hidden': 'true' } ),
					el( 'input', { ...common, type: 'url', value: value || '', placeholder: 'https://', onChange: ( e ) => set( e.target.value ) } )
				);

			case 'email':
				return el(
					'div',
					{ className: 'desk-fields__with-icon' },
					el( 'span', { className: 'dashicons dashicons-email', 'aria-hidden': 'true' } ),
					el( 'input', { ...common, type: 'email', value: value || '', onChange: ( e ) => set( e.target.value ) } )
				);

			case 'image':
				return el(
					'div',
					{ className: 'desk-fields__image' },
					value ? el( 'img', { src: value, alt: '' } ) : el( 'div', { className: 'desk-fields__noimage' }, 'No image' ),
					el(
						'div',
						{ className: 'desk-fields__imagebuttons' },
						el(
							MediaUploadCheck,
							null,
							el( MediaUpload, {
								allowedTypes: [ 'image' ],
								onSelect: ( media ) => set( media.url ),
								render: ( { open } ) => el( Button, { variant: 'secondary', onClick: open }, value ? 'Replace image' : 'Choose image' ),
							} )
						),
						value ? el( Button, { variant: 'link', isDestructive: true, onClick: () => set( '' ) }, 'Remove' ) : null
					)
				);

			default:
				return el( 'input', { ...common, type: 'text', value: value || '', maxLength: field.maxLength || undefined, onChange: ( e ) => set( e.target.value ) } );
		}
	}

	function Cell( { field, value, set } ) {
		const empty = value === '' || value === null || value === undefined;
		const counter = field.maxLength > 0 && ( field.type === 'text' || field.type === 'textarea' ) ? el( 'span', { className: 'desk-fields__count' }, String( value || '' ).length + ' / ' + field.maxLength ) : null;

		return el(
			'div',
			{ className: 'desk-fields__cell' + ( field.required && empty && field.type !== 'toggle' ? ' is-missing' : '' ), style: { gridColumn: 'span ' + span( field ) } },
			el(
				'label',
				{ className: 'desk-fields__label', htmlFor: 'desk-field-' + field.key },
				field.label,
				field.required ? el( 'span', { className: 'desk-fields__star', title: 'Required' }, ' *' ) : null,
				counter
			),
			field.help ? el( 'p', { className: 'desk-fields__help' }, field.help ) : null,
			input( field, value, set )
		);
	}

	function FieldBox() {
		// This box is drawn outside the editor's blocks, so it names the post itself.
		const { postType, postId } = useSelect( ( select ) => ( { postType: select( 'core/editor' ).getCurrentPostType(), postId: select( 'core/editor' ).getCurrentPostId() } ), [] );
		const [ meta, setMeta ] = useEntityProp( 'postType', postType, 'meta', postId );

		if ( ! meta ) {
			return el( 'p', { className: 'desk-fields__loading' }, 'Loading fields…' );
		}

		return el(
			'div',
			{ className: 'desk-fields__grid' },
			fields.map( ( field ) =>
				el( Cell, {
					key: field.key,
					field,
					value: meta[ field.key ],
					set: ( value ) => setMeta( { ...meta, [ field.key ]: value } ),
				} )
			)
		);
	}

	// The box is printed by PHP; Gutenberg moves it into its meta box area. Draw into it once it
	// exists (moving it later keeps what React drew).
	wp.domReady( () => {
		const mount = () => {
			const node = document.getElementById( 'desk-fields-root' );

			if ( ! node || node.dataset.mounted ) {
				return Boolean( node );
			}

			node.dataset.mounted = '1';

			if ( wp.element.createRoot ) {
				wp.element.createRoot( node ).render( el( FieldBox ) );
			} else {
				wp.element.render( el( FieldBox ), node );
			}

			return true;
		};

		if ( ! mount() ) {
			const watch = new MutationObserver( () => mount() && watch.disconnect() );
			watch.observe( document.body, { childList: true, subtree: true } );
		}
	} );
} )( window.wp, window.deskFieldBox || [] );
