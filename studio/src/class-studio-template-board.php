<?php
/**
 * The Templates canvas: templates grouped by what they show.
 *
 * - Pages: home, page, 404, the real pages (About, Contact, Privacy policy, Terms: page-{slug}.html)
 *   and any template that belongs to no post type. "add" lists the real pages not made yet.
 * - Blog (WordPress posts): archive and single.
 * - One group per post type in the Runtime schema (plugins/desk-runtime/schema/post-types):
 *   archive (only when it has an archive) and single.
 *
 * A card whose file does not exist yet has exists = false; Studio shows it as "Create".
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Template_Board {

	const SCHEMA = 'plugins/desk-runtime/schema/post-types';

	private $templates;

	/** Template slug => entry from Desk_Studio_Templates::all(). */
	private $existing = array();

	/** Slugs already placed in a group. */
	private $placed = array();

	public function __construct( Desk_Studio_Templates $templates ) {
		$this->templates = $templates;
	}

	/**
	 * @return array[] Groups: { key, title, archive (bool|null), cards: [ { slug, label, title, file, preview, exists } ] }.
	 */
	public function groups() {
		$this->existing = array();
		$this->placed   = array();

		foreach ( $this->templates->all() as $item ) {
			$this->existing[ $item['slug'] ] = $item;
		}

		$types = array();

		$types[] = $this->group( 'post', 'Blog', true, array( 'archive' => 'Archive', 'single' => 'Single' ) );

		foreach ( $this->post_types() as $type ) {
			$cards = array();

			// An archive template stays with its type even after the archive is switched off.
			if ( $type['has_archive'] || isset( $this->existing[ 'archive-' . $type['slug'] ] ) ) {
				$cards[ 'archive-' . $type['slug'] ] = 'Archive';
			}

			$cards[ 'single-' . $type['slug'] ] = 'Single';
			$types[]                            = $this->group( $type['slug'], $type['plural'], $type['has_archive'], $cards );
		}

		// Pages last to compute (it takes what is left), first to show.
		$pages = array(
			'index' => 'Home',
			'page'  => 'Page',
			'404'   => 'Not found',
		);

		foreach ( array_keys( $this->existing ) as $slug ) {
			if ( ! isset( $pages[ $slug ] ) && ! isset( $this->placed[ $slug ] ) ) {
				$pages[ $slug ] = $this->templates->title( $slug );
			}
		}

		$group = $this->group( 'pages', 'Pages', null, $pages );

		// Real pages that can still be added (About, Contact, ...).
		$group['add'] = array();

		foreach ( Desk_Studio_Templates::PAGES as $key => $title ) {
			if ( ! isset( $this->existing[ 'page-' . $key ] ) ) {
				$group['add'][] = array(
					'key'   => $key,
					'title' => $title,
				);
			}
		}

		// Templates with a fixed meaning keep their name (WordPress picks them by it).
		// page: the address of a real page (renaming it changes the address).
		foreach ( $group['cards'] as &$card ) {
			$card['rename'] = $card['exists'] && ! in_array( $card['slug'], array( 'index', 'page', '404', 'front-page', 'home', 'search' ), true );
			$card['page']   = preg_match( '/^page-(.+)$/', $card['slug'], $m ) ? $m[1] : '';
		}
		unset( $card );

		return array_merge( array( $group ), $types );
	}

	/** archive: true/false shows the "has archive" pill; null shows none. */
	private function group( $key, $title, $archive, array $cards ) {
		$list = array();

		foreach ( $cards as $slug => $label ) {
			$list[] = $this->card( (string) $slug, $label );
		}

		return array(
			'key'     => $key,
			'title'   => $title,
			'archive' => $archive,
			'cards'   => $list,
		);
	}

	private function card( $slug, $label ) {
		$this->placed[ $slug ] = true;
		$exists                = isset( $this->existing[ $slug ] );

		return array(
			'slug'    => $slug,
			'label'   => $label,
			'title'   => $this->templates->title( $slug ),
			'file'    => $this->templates->path( $slug ),
			'preview' => $exists ? $this->existing[ $slug ]['preview'] : '',
			'exists'  => $exists,
			'delete'  => $exists && ! in_array( $slug, Desk_Studio_Templates::KEEP, true ),
			'rename'  => false, // archive-x / single-x follow their post type's name
		);
	}

	/** Post types from the Runtime schema files (the same files the Runtime plugin registers). */
	private function post_types() {
		$list  = array();
		$files = glob( WP_CONTENT_DIR . '/' . self::SCHEMA . '/*.json' );

		foreach ( $files ? $files : array() as $file ) {
			$def = json_decode( (string) file_get_contents( $file ), true );

			if ( ! is_array( $def ) || empty( $def['slug'] ) || ! $this->templates->is_valid_slug( $def['slug'] ) ) {
				continue;
			}

			$list[] = array(
				'slug'        => $def['slug'],
				'plural'      => $def['plural'] ?? ucfirst( $def['slug'] ),
				'has_archive' => (bool) ( $def['has_archive'] ?? false ),
			);
		}

		usort( $list, fn( $a, $b ) => strcmp( $a['plural'], $b['plural'] ) );

		return $list;
	}
}
