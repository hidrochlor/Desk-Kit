<?php
/**
 * Menu editor: the links of the Navigation blocks in a part file (header, footer).
 *
 * Links are written into the part as WordPress navigation-link blocks, so they live in the theme
 * and deploy with it. Each link is stored by address (kind "custom": "/about/", "/cars/", "#contact",
 * "https://..."), never by database id, because ids differ between local and the server.
 *
 *   <!-- wp:navigation {"className":"header__nav"} -->
 *   <!-- wp:navigation-link {"label":"About","url":"/about/","kind":"custom"} /-->
 *   <!-- /wp:navigation -->
 *
 * An empty menu shows nothing (the Runtime plugin turns off WordPress's all-pages fallback).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Menus {

	private function file( $part ) {
		return WP_CONTENT_DIR . '/themes/desk-theme/parts/' . $part . '.html';
	}

	private function valid( $part ) {
		return 1 === preg_match( '/^[a-z][a-z0-9-]{0,40}$/', (string) $part ) && is_file( $this->file( $part ) );
	}

	/**
	 * @return array|WP_Error { file, menus: [ { index, name, links: [ { label, url, newTab } ] } ], suggestions }
	 */
	public function read( $part ) {
		if ( ! $this->valid( $part ) ) {
			return new WP_Error( 'desk_studio_menu', 'Unknown part.', array( 'status' => 404 ) );
		}

		$menus = array();
		$index = 0;

		$this->walk(
			parse_blocks( (string) file_get_contents( $this->file( $part ) ) ),
			function ( array $block ) use ( &$menus, &$index ) {
				$links = array();

				foreach ( $block['innerBlocks'] as $inner ) {
					if ( 'core/navigation-link' === $inner['blockName'] ) {
						$links[] = array(
							'label'  => (string) ( $inner['attrs']['label'] ?? '' ),
							'url'    => (string) ( $inner['attrs']['url'] ?? '' ),
							'newTab' => ! empty( $inner['attrs']['opensInNewTab'] ),
						);
					}
				}

				$menus[] = array(
					'index' => $index++,
					'name'  => (string) ( $block['attrs']['className'] ?? 'Menu' ),
					'links' => $links,
					'other' => count( $block['innerBlocks'] ) - count( $links ), // submenus etc. (kept as they are)
				);
			}
		);

		return array(
			'file'        => 'themes/desk-theme/parts/' . $part . '.html',
			'menus'       => $menus,
			'suggestions' => $this->suggestions(),
		);
	}

	/**
	 * Replaces the links of the menu at $index. Other blocks in the part are written back as they were.
	 *
	 * @return array|WP_Error The menus after saving.
	 */
	public function save( $part, $index, $links ) {
		if ( ! $this->valid( $part ) ) {
			return new WP_Error( 'desk_studio_menu', 'Unknown part.', array( 'status' => 404 ) );
		}

		$clean = array();

		foreach ( (array) $links as $link ) {
			$label = trim( sanitize_text_field( (string) ( $link['label'] ?? '' ) ) );
			$url   = trim( (string) ( $link['url'] ?? '' ) );

			if ( '' === $label || '' === $url ) {
				continue;
			}

			// Site addresses (/about/), anchors (#contact) and full links only.
			$url = ( '/' === $url[0] || '#' === $url[0] ) ? preg_replace( '/[^\w\-\/#.?=&%~+]/u', '', $url ) : esc_url_raw( $url );

			if ( '' === $url ) {
				continue;
			}

			$attrs = array(
				'label' => $label,
				'url'   => $url,
				'kind'  => 'custom',
			);

			if ( ! empty( $link['newTab'] ) ) {
				$attrs['opensInNewTab'] = true;
			}

			$clean[] = array(
				'blockName'    => 'core/navigation-link',
				'attrs'        => $attrs,
				'innerBlocks'  => array(),
				'innerHTML'    => '',
				'innerContent' => array(),
			);
		}

		$blocks = parse_blocks( (string) file_get_contents( $this->file( $part ) ) );
		$count  = 0;
		$found  = false;

		$blocks = $this->map(
			$blocks,
			function ( array $block ) use ( $index, $clean, &$count, &$found ) {
				if ( $count++ !== (int) $index ) {
					return $block;
				}

				$found = true;

				// New links first, then whatever else the menu had (submenus...), unchanged.
				$others               = array_values( array_filter( $block['innerBlocks'], fn( $b ) => 'core/navigation-link' !== $b['blockName'] ) );
				$block['innerBlocks'] = array_merge( $clean, $others );
				$block['innerHTML']   = '';
				$block['innerContent'] = array();

				foreach ( $block['innerBlocks'] as $ignored ) {
					$block['innerContent'][] = "\n";
					$block['innerContent'][] = null;
				}

				if ( $block['innerBlocks'] ) {
					$block['innerContent'][] = "\n";
				}

				return $block;
			}
		);

		if ( ! $found ) {
			return new WP_Error( 'desk_studio_menu', 'This menu is not in the part any more.', array( 'status' => 409 ) );
		}

		if ( false === file_put_contents( $this->file( $part ), serialize_blocks( $blocks ), LOCK_EX ) ) {
			return new WP_Error( 'desk_studio_menu', 'Could not write the part.', array( 'status' => 500 ) );
		}

		return $this->read( $part );
	}

	/** Addresses to pick from: Home, the real pages (page-x templates), content type archives. */
	private function suggestions() {
		$list = array(
			array(
				'label' => 'Home',
				'url'   => '/',
			),
		);

		foreach ( (array) glob( WP_CONTENT_DIR . '/themes/desk-theme/templates/page-*.html' ) as $file ) {
			$slug   = substr( basename( $file, '.html' ), 5 );
			$list[] = array(
				'label' => Desk_Studio_Templates::PAGES[ $slug ] ?? ucfirst( str_replace( '-', ' ', $slug ) ),
				'url'   => '/' . $slug . '/',
			);
		}

		foreach ( (array) glob( WP_CONTENT_DIR . '/plugins/desk-runtime/schema/post-types/*.json' ) as $file ) {
			$type = json_decode( (string) file_get_contents( $file ), true );

			if ( is_array( $type ) && ! empty( $type['slug'] ) && ! empty( $type['has_archive'] ) ) {
				$list[] = array(
					'label' => (string) ( $type['plural'] ?? $type['slug'] ),
					'url'   => '/' . $type['slug'] . '/',
				);
			}
		}

		return $list;
	}

	/** Calls $visit for every Navigation block, in document order. */
	private function walk( array $blocks, callable $visit ) {
		foreach ( $blocks as $block ) {
			if ( 'core/navigation' === $block['blockName'] ) {
				$visit( $block );
			}

			if ( ! empty( $block['innerBlocks'] ) ) {
				$this->walk( $block['innerBlocks'], $visit );
			}
		}
	}

	/** Returns the blocks with every Navigation block passed through $change (document order). */
	private function map( array $blocks, callable $change ) {
		foreach ( $blocks as $i => $block ) {
			if ( 'core/navigation' === $block['blockName'] ) {
				$block = $change( $block );
			}

			if ( ! empty( $block['innerBlocks'] ) && 'core/navigation' !== $block['blockName'] ) {
				$block['innerBlocks'] = $this->map( $block['innerBlocks'], $change );
			}

			$blocks[ $i ] = $block;
		}

		return $blocks;
	}
}
