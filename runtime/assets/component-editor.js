/**
 * The Component block in WordPress's editor (Gutenberg): choose a component built in Desk Studio
 * and fill in its properties in the block settings. The block shows the real component (drawn by
 * the server). Loops are made in Studio only; here a copy just takes the values you type.
 * window.deskComponents = { name: { title, props: [ { key, label, type, default } ] } }
 */
( function ( wp, components ) {
	'use strict';

	const el = wp.element.createElement;
	const { InspectorControls, useBlockProps, MediaUpload, MediaUploadCheck } = wp.blockEditor;
	const { PanelBody, TextControl, TextareaControl, SelectControl, Button, Placeholder } = wp.components;
	const ServerSideRender = wp.serverSideRender;

	const choices = [ { label: 'Choose a component', value: '' } ].concat(
		Object.keys( components ).map( ( name ) => ( { label: components[ name ].title, value: name } ) )
	);

	function field( prop, value, set ) {
		const label = prop.label;
		const help = prop.default ? 'Empty = ' + prop.default : '';

		if ( prop.type === 'textarea' ) {
			return el( TextareaControl, { key: prop.key, label, help, value, onChange: set } );
		}

		if ( prop.type === 'image' ) {
			return el(
				'div',
				{ key: prop.key, style: { marginBottom: '16px' } },
				el( 'p', { style: { margin: '0 0 8px' } }, label ),
				value ? el( 'img', { src: value, alt: '', style: { maxWidth: '100%', display: 'block', marginBottom: '8px' } } ) : null,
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
			);
		}

		return el( TextControl, {
			key: prop.key,
			label,
			help,
			value,
			type: prop.type === 'number' ? 'number' : prop.type === 'url' ? 'url' : 'text',
			onChange: set,
		} );
	}

	function Edit( { attributes, setAttributes } ) {
		const blockProps = useBlockProps();
		const component = components[ attributes.name ];
		const props = attributes.props || {};
		const picker = el( SelectControl, {
			label: 'Component',
			value: attributes.name,
			options: choices,
			onChange: ( name ) => setAttributes( { name, props: {} } ),
		} );
		const fields = component
			? component.props.map( ( prop ) =>
				field( prop, props[ prop.key ] || '', ( value ) => setAttributes( { props: Object.assign( {}, props, { [ prop.key ]: value } ) } ) )
			)
			: [];

		return el(
			'div',
			blockProps,
			el( InspectorControls, null, el( PanelBody, { title: component ? component.title : 'Component' }, picker, fields ) ),
			component
				? el( ServerSideRender, { block: 'desk/component', attributes: { name: attributes.name, props } } )
				: el( Placeholder, { icon: 'screenoptions', label: 'Component', instructions: 'Choose one of the components made in Desk Studio.' }, picker )
		);
	}

	wp.blocks.registerBlockType( 'desk/component', {
		apiVersion: 3,
		title: 'Component',
		icon: 'screenoptions',
		category: 'design',
		attributes: {
			name: { type: 'string', default: '' },
			props: { type: 'object', default: {} },
			map: { type: 'object', default: {} },
		},
		supports: { html: false, className: false, customClassName: false },
		edit: Edit,
		save: () => null,
	} );
} )( window.wp, window.deskComponents || {} );
