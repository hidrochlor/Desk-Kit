<?php
/**
 * The component library (Components panel): reusable pieces built once and used many times,
 * each copy with its own values. Not to be confused with parts (sections, parts/x.html; see
 * Desk_Studio_Parts).
 *
 *   components/{name}.html              markup: one outer element; elements show properties
 *   components/{name}.json              { "title": "Car Card", "props": [ { key, label, type, default } ] }
 *   styles/components/_{name}.scss      styles (in main.css with the parts' styles)
 *   assets/js/components/{name}.js      script (optional)
 *
 * The Runtime plugin draws them (Desk_Components). A name is unique across parts and components:
 * they share the styles and scripts folders.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Library {

	const THEME = 'themes/desk-theme';
	const DIR   = 'themes/desk-theme/components';
	const TYPES = array( 'text', 'textarea', 'url', 'image', 'number' );

	public function paths( $name ) {
		return array(
			'html' => self::DIR . '/' . $name . '.html',
			'json' => self::DIR . '/' . $name . '.json',
			'scss' => self::THEME . '/styles/components/_' . $name . '.scss',
			'js'   => self::THEME . '/assets/js/components/' . $name . '.js',
		);
	}

	public function exists( $name ) {
		return is_file( WP_CONTENT_DIR . '/' . self::DIR . '/' . $name . '.json' );
	}

	/**
	 * Names of every component (one per .json).
	 */
	public function names() {
		$names = array();

		foreach ( glob( WP_CONTENT_DIR . '/' . self::DIR . '/*.json' ) ?: array() as $file ) {
			$name = basename( $file, '.json' );

			if ( preg_match( '/^[a-z][a-z0-9-]*$/', $name ) ) {
				$names[] = $name;
			}
		}

		sort( $names );
		return $names;
	}

	/**
	 * [ { name, title, props, files, used, kind: 'component' } ]. "files" has the same keys as a
	 * part's (html, scss, js) so Studio opens a component the way it opens a part.
	 */
	public function all() {
		$used = $this->used();
		$list = array();

		foreach ( $this->names() as $name ) {
			$data  = $this->read( $name );
			$files = array();

			foreach ( $this->paths( $name ) as $type => $rel ) {
				$files[ $type ] = is_file( WP_CONTENT_DIR . '/' . $rel ) ? $rel : null;
			}

			$list[] = array(
				'name'  => $name,
				'kind'  => 'component',
				'title' => $data['title'],
				'props' => $data['props'],
				'files' => $files,
				'used'  => isset( $used[ $name ] ) ? $used[ $name ] : 0,
			);
		}

		return $list;
	}

	public function read( $name ) {
		$file = WP_CONTENT_DIR . '/' . self::DIR . '/' . $name . '.json';
		$data = is_file( $file ) ? json_decode( (string) file_get_contents( $file ), true ) : null;
		$data = is_array( $data ) ? $data : array();

		return array(
			'title' => isset( $data['title'] ) ? (string) $data['title'] : $name,
			'props' => $this->clean_props( isset( $data['props'] ) ? $data['props'] : array() ),
		);
	}

	/**
	 * Makes a component from its title ("Car Card" -> car-card): its four files. The markup is a
	 * bare <div> (no class, no styles), as new parts start; Auto-BEM names it after the component.
	 *
	 * @return array|WP_Error The new component (as in all()).
	 */
	public function create( $title ) {
		$title = trim( wp_strip_all_tags( (string) $title ) );
		$name  = sanitize_title( $title );

		if ( '' === $title || ! preg_match( '/^[a-z][a-z0-9-]{0,40}$/', $name ) ) {
			return new WP_Error( 'desk_studio_name', 'Give it a name that starts with a letter, e.g. Card or Call to action.', array( 'status' => 400 ) );
		}

		if ( $this->taken( $name ) ) {
			return new WP_Error( 'desk_studio_exists', '"' . $name . '" is already a part or a component.', array( 'status' => 409 ) );
		}

		$starts = array(
			'html' => '<!-- wp:group -->' . "\n" . '<div class="wp-block-group"></div>' . "\n" . '<!-- /wp:group -->' . "\n",
			'json' => $this->json( $title, array() ),
			'scss' => '',
			'js'   => '',
		);

		foreach ( $this->paths( $name ) as $type => $rel ) {
			$abs = WP_CONTENT_DIR . '/' . $rel;
			wp_mkdir_p( dirname( $abs ) );

			if ( false === file_put_contents( $abs, $starts[ $type ], LOCK_EX ) ) {
				return new WP_Error( 'desk_studio_write', 'Could not create the files.', array( 'status' => 500 ) );
			}
		}

		return $this->find( $name );
	}

	/**
	 * Saves the title and the list of properties.
	 *
	 * @return array|WP_Error The component.
	 */
	public function save( $name, $title, $props ) {
		if ( ! $this->exists( $name ) ) {
			return new WP_Error( 'desk_studio_missing', 'No such component.', array( 'status' => 404 ) );
		}

		$title = trim( wp_strip_all_tags( (string) $title ) );
		$title = '' !== $title ? $title : $this->read( $name )['title'];
		$file  = WP_CONTENT_DIR . '/' . self::DIR . '/' . $name . '.json';

		if ( false === file_put_contents( $file, $this->json( $title, $this->clean_props( $props ) ), LOCK_EX ) ) {
			return new WP_Error( 'desk_studio_write', 'Could not save the component.', array( 'status' => 500 ) );
		}

		return $this->find( $name );
	}

	/**
	 * Deletes a component's files. Refused while a template, part or component uses it.
	 *
	 * @return true|WP_Error
	 */
	public function delete( $name ) {
		if ( ! $this->exists( $name ) ) {
			return new WP_Error( 'desk_studio_missing', 'No such component.', array( 'status' => 404 ) );
		}

		$used = $this->used();

		if ( ! empty( $used[ $name ] ) ) {
			return new WP_Error( 'desk_studio_used', 'Still used ' . $used[ $name ] . ' time(s). Remove those copies first.', array( 'status' => 409 ) );
		}

		foreach ( $this->paths( $name ) as $rel ) {
			$abs = WP_CONTENT_DIR . '/' . $rel;

			if ( is_file( $abs ) ) {
				unlink( $abs );
			}
		}

		return true;
	}

	/**
	 * name => how many copies the templates, parts and components hold.
	 */
	public function used() {
		$counts = array();
		$files  = array_merge(
			glob( WP_CONTENT_DIR . '/' . self::THEME . '/templates/*.html' ) ?: array(),
			glob( WP_CONTENT_DIR . '/' . self::THEME . '/parts/*.html' ) ?: array(),
			glob( WP_CONTENT_DIR . '/' . self::DIR . '/*.html' ) ?: array()
		);

		foreach ( $files as $file ) {
			if ( preg_match_all( '/<!--\s+wp:desk\/component\s+(\{.*?\})\s*\/?-->/s', (string) file_get_contents( $file ), $matches ) ) {
				foreach ( $matches[1] as $json ) {
					$attrs = json_decode( $json, true );
					$name  = is_array( $attrs ) && isset( $attrs['name'] ) ? (string) $attrs['name'] : '';

					if ( '' !== $name ) {
						$counts[ $name ] = ( isset( $counts[ $name ] ) ? $counts[ $name ] : 0 ) + 1;
					}
				}
			}
		}

		return $counts;
	}

	/**
	 * A name already in use by a part or a component (they share the styles and scripts folders).
	 */
	public function taken( $name ) {
		foreach ( array( '/parts/' . $name . '.html', '/styles/components/_' . $name . '.scss', '/assets/js/components/' . $name . '.js', '/components/' . $name . '.html', '/components/' . $name . '.json' ) as $rel ) {
			if ( file_exists( WP_CONTENT_DIR . '/' . self::THEME . $rel ) ) {
				return true;
			}
		}

		return false;
	}

	private function find( $name ) {
		foreach ( $this->all() as $item ) {
			if ( $item['name'] === $name ) {
				return $item;
			}
		}

		return new WP_Error( 'desk_studio_missing', 'No such component.', array( 'status' => 404 ) );
	}

	private function json( $title, $props ) {
		return wp_json_encode(
			array(
				'title' => $title,
				'props' => $props,
			),
			JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE
		) . "\n";
	}

	/**
	 * [ { key, label, type, default } ]: key lowercase (a-z, 0-9, _), unique; type one of TYPES.
	 */
	public function clean_props( $props ) {
		$clean = array();

		foreach ( is_array( $props ) ? $props : array() as $prop ) {
			if ( ! is_array( $prop ) ) {
				continue;
			}

			$key = isset( $prop['key'] ) ? (string) $prop['key'] : '';

			if ( ! preg_match( '/^[a-z][a-z0-9_]{0,40}$/', $key ) || isset( $clean[ $key ] ) ) {
				continue;
			}

			$clean[ $key ] = array(
				'key'     => $key,
				'label'   => isset( $prop['label'] ) && '' !== trim( (string) $prop['label'] ) ? trim( wp_strip_all_tags( (string) $prop['label'] ) ) : $key,
				'type'    => isset( $prop['type'] ) && in_array( $prop['type'], self::TYPES, true ) ? $prop['type'] : 'text',
				'default' => isset( $prop['default'] ) ? (string) $prop['default'] : '',
			);
		}

		return array_values( $clean );
	}
}
