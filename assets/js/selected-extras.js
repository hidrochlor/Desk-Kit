( function ( ds ) {
	'use strict';

	// Parts of the Selected panel for components and loops. Each builds its fields and reports
	// changes through a callback; PropsPanel shows them, BlockActions writes them.

	const el = ( tag, className, text ) => {
		const node = document.createElement( tag );

		if ( className ) {
			node.className = className;
		}

		if ( text !== undefined ) {
			node.textContent = text;
		}

		return node;
	};

	// A labelled field, like PropsPanel.field. group: the control holds buttons (no <label>).
	const field = ( label, control, help = '', group = false ) => {
		const wrap = el( group ? 'div' : 'label', 'ds-props__field' );

		wrap.append( el( 'span', 'ds-props__label', label ), control );

		if ( help ) {
			wrap.append( el( 'span', 'ds-props__help', help ) );
		}

		return wrap;
	};

	// A text box that reports its value when left (or on Enter).
	const textBox = ( value, onCommit, { placeholder = '', type = 'text', multiline = false } = {} ) => {
		const box = el( multiline ? 'textarea' : 'input' );

		if ( multiline ) {
			box.rows = 3;
		} else {
			box.type = type;
			box.addEventListener( 'keydown', ( event ) => {
				if ( event.key === 'Enter' ) {
					event.preventDefault();
					box.blur();
				}
			} );
		}

		box.value = value || '';
		box.placeholder = placeholder;
		box.addEventListener( 'change', () => onCommit( box.value ) );
		return box;
	};

	// One copy of a component: a field per property. Outside a loop you type the values. Inside a
	// loop each property can instead come from the post (its title, link, image or a field).
	// onChange( props, map ) with the whole new set.
	class ComponentValues {
		// Where a loop's post can give a value (besides the type's own fields).
		static POST_SOURCES = [
			{ value: 'post.title', label: 'Title' },
			{ value: 'post.link_title', label: 'Title, as a link' },
			{ value: 'post.url', label: 'Link (address)' },
			{ value: 'post.image', label: 'Featured image' },
			{ value: 'post.image_alt', label: 'Featured image: alt text' },
			{ value: 'post.excerpt', label: 'Excerpt' },
			{ value: 'post.date', label: 'Date' },
		];

		// Type marks, as in the Content hub's field cards.
		static MARKS = { text: 'T', textarea: '¶', url: '↗', image: '▣', number: '#' };
		static TYPE_NAMES = { text: 'Text', textarea: 'Long text', url: 'Link', image: 'Image', number: 'Number' };

		// component: { title, props }; attrs: the copy's block attributes;
		// loop: null, or { label, fields: [ { key, label } ] } when the copy is inside a loop.
		// One row per property: its type mark, its label, then its value (typed, or in a loop
		// where it comes from).
		static build( component, attrs, loop, { onChange, chooseImage } ) {
			const props = { ...( attrs.props || {} ) };
			const map = { ...( attrs.map || {} ) };
			const box = el( 'div', 'ds-props__group' );
			const send = () => onChange( { ...props }, { ...map } );

			if ( ! component ) {
				box.append( el( 'p', 'ds-props__help', 'This component no longer exists.' ) );
				return box;
			}

			if ( ! component.props.length ) {
				box.append( el( 'p', 'ds-props__help', component.title + ' has no properties yet. Add them in the Components panel (edit the component).' ) );
				return box;
			}

			const list = el( 'div', 'ds-cv' );

			box.append( el( 'p', 'ds-props__help', loop ? 'In a loop over ' + loop.label + ': each property comes from the post, or is typed here (the same on every post).' : 'This copy\'s values. Empty = the component\'s default.' ), list );

			component.props.forEach( ( prop ) => {
				const row = el( 'div', 'ds-cv__row' );
				const mark = el( 'span', 'ds-cv__mark', ComponentValues.MARKS[ prop.type ] || 'T' );
				const body = el( 'div', 'ds-cv__body' );
				const input = ComponentValues.input( prop, props[ prop.key ] || '', ( value ) => {
					props[ prop.key ] = value;
					send();
				}, chooseImage );

				mark.title = ComponentValues.TYPE_NAMES[ prop.type ] || 'Text';
				body.append( el( 'span', 'ds-cv__label', prop.label ) );

				if ( loop ) {
					const source = new ds.Dropdown( {
						className: 'ds-cv__source',
						options: [
							{ value: '', label: 'Typed here' },
							...ComponentValues.POST_SOURCES,
							...loop.fields.map( ( item ) => ( { value: 'meta.' + item.key, label: 'Field: ' + item.label } ) ),
						],
						value: map[ prop.key ] || '',
						onChange: ( value ) => {
							if ( value ) {
								map[ prop.key ] = value;
								delete props[ prop.key ];
							} else {
								delete map[ prop.key ];
							}

							send();
						},
					} );

					source.el.setAttribute( 'aria-label', prop.label + ': comes from' );
					body.append( source.el );

					if ( ! map[ prop.key ] ) {
						body.append( input );
					}
				} else {
					body.append( input );
				}

				row.append( mark, body );
				list.append( row );
			} );

			return box;
		}

		static input( prop, value, onCommit, chooseImage ) {
			if ( prop.type === 'image' ) {
				const wrap = el( 'div', 'ds-props__imagepick' );
				const url = textBox( value, onCommit, { placeholder: 'Image address' } );
				const pick = el( 'button', 'ds-btn', 'Choose' );

				pick.type = 'button';
				pick.addEventListener( 'click', async () => {
					const chosen = await chooseImage();

					if ( chosen ) {
						url.value = chosen.url;
						onCommit( chosen.url );
					}
				} );
				wrap.append( url, pick );
				return wrap;
			}

			return textBox( value, onCommit, {
				placeholder: prop.default || 'Empty',
				type: prop.type === 'number' ? 'number' : prop.type === 'url' ? 'url' : 'text',
				multiline: prop.type === 'textarea',
			} );
		}
	}

	// A loop: which posts, how many, in what order, and what shows when there are none.
	// onChange( settings ) with only what changed: { postType, inherit, perPage, order, orderBy, empty }.
	class LoopSettings {
		static ORDERS = [
			{ value: 'date/desc', label: 'Newest first' },
			{ value: 'date/asc', label: 'Oldest first' },
			{ value: 'title/asc', label: 'Title A to Z' },
			{ value: 'title/desc', label: 'Title Z to A' },
		];

		// query: the loop's query attributes; types: [ { value, label } ]; empty: its "none" text.
		static build( query, types, empty, { onChange } ) {
			const box = el( 'div', 'ds-props__group' );
			const type = new ds.Dropdown( {
				className: 'ds-props__dd',
				options: types,
				value: query.postType || 'post',
				onChange: ( postType ) => onChange( { postType } ),
			} );
			const inherit = el( 'input' );
			const inheritLabel = el( 'label', 'ds-props__check' );
			const perPage = textBox( String( query.perPage || 12 ), ( value ) => onChange( { perPage: Math.max( -1, parseInt( value, 10 ) || 12 ) } ), { type: 'number' } );
			const order = new ds.Dropdown( {
				className: 'ds-props__dd',
				options: LoopSettings.ORDERS,
				value: ( query.orderBy || 'date' ) + '/' + ( query.order || 'desc' ),
				onChange: ( value ) => {
					const [ orderBy, direction ] = value.split( '/' );
					onChange( { orderBy, order: direction } );
				},
			} );
			const none = textBox( empty, ( value ) => onChange( { empty: value } ), { placeholder: 'e.g. Nothing here yet. Check back soon.' } );

			inherit.type = 'checkbox';
			inherit.checked = Boolean( query.inherit );
			inherit.addEventListener( 'change', () => onChange( { inherit: inherit.checked } ) );
			inheritLabel.append( inherit, ' Use the posts of this address (archive pages)' );

			box.append(
				field( 'Posts of', type.el, 'Each post shows the loop\'s item (put a component in it).', true ),
				inheritLabel,
				el( 'p', 'ds-props__help', 'On an archive template keep this on: WordPress then lists the posts for the address (/cars/, a category, page 2). Off: the loop picks its own posts with the settings below.' ),
				field( 'How many', perPage, '-1 = all of them.' ),
				field( 'Order', order.el, '', true ),
				field( 'When there are none', none, 'Shown instead of the list. Empty = nothing.' )
			);

			return box;
		}
	}

	// While editing a component: which property an element shows. One dropdown per attribute
	// the element can take from a property (a heading's text; a button's text and link; an
	// image's address and alt text). "+ New property" makes one from this element and connects it.
	class PropBinding {
		// Block -> [ [ attribute, label ] ]: what WordPress lets a property fill (Block Bindings).
		static ATTRIBUTES = {
			paragraph: [ [ 'content', 'Text' ] ],
			heading: [ [ 'content', 'Text' ] ],
			'list-item': [ [ 'content', 'Text' ] ],
			button: [ [ 'text', 'Text' ], [ 'url', 'Link' ] ],
			image: [ [ 'url', 'Image' ], [ 'alt', 'Alt text' ] ],
		};

		static supports( block ) {
			return Boolean( PropBinding.ATTRIBUTES[ block ] );
		}

		// props: the component's properties; bindings: the element's metadata.bindings.
		static build( block, props, bindings, { onChange, onNew } ) {
			const box = el( 'div', 'ds-props__group' );

			box.append( el( 'p', 'ds-props__help', 'Connect it to a property: each copy of the component can then show its own value.' ) );

			PropBinding.ATTRIBUTES[ block ].forEach( ( [ attribute, label ] ) => {
				const current = bindings && bindings[ attribute ] && bindings[ attribute ].source === 'desk/prop' ? bindings[ attribute ].args.key : '';
				const dropdown = new ds.Dropdown( {
					className: 'ds-props__dd',
					options: [ { value: '', label: 'Not connected' }, ...props.map( ( prop ) => ( { value: prop.key, label: prop.label } ) ), { value: '+', label: '+ New property' } ],
					value: current,
					onChange: ( key ) => ( key === '+' ? onNew( attribute ) : onChange( attribute, key ) ),
				} );

				box.append( field( label + ' from property', dropdown.el, '', true ) );
			} );

			return box;
		}
	}

	ds.ComponentValues = ComponentValues;
	ds.LoopSettings = LoopSettings;
	ds.PropBinding = PropBinding;
} )( window.DeskStudio );
