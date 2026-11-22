<?php
/**
 * Removes files a deploy no longer has. Hostinger's Git deployment copies the repository's files
 * but never deletes one (checked 22 Nov 2026: a file deleted and pushed stayed on the server), so a
 * deleted template would stay and WordPress would keep using it.
 *
 * Studio writes into deploy.json the list of every file under the folders below in that commit
 * ("files"). The first request that sees a new deploy id deletes, under those folders only, every
 * file that is not on the list, then empty folders. Uploads, WordPress and other plugins are never
 * touched.
 *
 * Never on the laptop: there, files switched off in Settings > Deploy wait unsent, and the list
 * would not hold them. Skipped when Studio is loaded, or when desk-content/site.php names this
 * site's own address (the laptop that wrote it).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Deploy_Cleanup {

	const OPTION = 'desk_files_cleaned';

	/** Folder (relative to wp-content) => a file it must list, else the list is not trusted. */
	const FOLDERS = array(
		'themes/desk-theme'    => 'style.css',
		'plugins/desk-runtime' => 'desk-runtime.php',
	);

	public function register() {
		// Before the content import (init 30): it reads the deploy's files.
		add_action( 'init', array( $this, 'maybe_clean' ), 20 );
	}

	public function maybe_clean() {
		$mark = json_decode( (string) @file_get_contents( DESK_RUNTIME_DIR . 'deploy.json' ), true ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		$id   = is_array( $mark ) ? (string) ( $mark['id'] ?? '' ) : '';

		if ( '' === $id || get_option( self::OPTION ) === $id ) {
			return;
		}

		update_option( self::OPTION, $id, false );

		if ( $this->is_laptop() || ! is_array( $mark['files'] ?? null ) ) {
			return;
		}

		$this->clean( $mark['files'] );
	}

	private function is_laptop() {
		if ( defined( 'DESK_STUDIO_VERSION' ) ) {
			return true;
		}

		$file = WP_CONTENT_DIR . '/desk-content/site.php';
		$text = is_file( $file ) ? (string) file_get_contents( $file ) : '';
		$site = json_decode( (string) preg_replace( '/^<\?php exit; \?>\s*/', '', $text ), true );

		return is_array( $site ) && untrailingslashit( (string) ( $site['home'] ?? '' ) ) === untrailingslashit( home_url() );
	}

	/**
	 * @param array $lists folder => list of paths relative to that folder.
	 * @return string[] what was deleted (relative to wp-content).
	 */
	public function clean( array $lists ) {
		$deleted = array();

		foreach ( self::FOLDERS as $folder => $must ) {
			$list = $lists[ $folder ] ?? null;

			if ( ! is_array( $list ) || ! in_array( $must, $list, true ) ) {
				continue;
			}

			$root = WP_CONTENT_DIR . '/' . $folder;
			$keep = array_flip( $list );

			if ( ! is_dir( $root ) ) {
				continue;
			}

			$items = new RecursiveIteratorIterator( new RecursiveDirectoryIterator( $root, FilesystemIterator::SKIP_DOTS ), RecursiveIteratorIterator::CHILD_FIRST );

			foreach ( $items as $item ) {
				$path = $item->getPathname();
				$rel  = str_replace( '\\', '/', substr( $path, strlen( $root ) + 1 ) );

				if ( $item->isDir() ) {
					if ( ! ( new FilesystemIterator( $path ) )->valid() ) {
						@rmdir( $path ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
					}
				} elseif ( ! isset( $keep[ $rel ] ) && @unlink( $path ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
					$deleted[] = $folder . '/' . $rel;
				}
			}
		}

		return $deleted;
	}
}
