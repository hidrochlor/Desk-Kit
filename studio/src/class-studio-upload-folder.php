<?php
/**
 * Studio's own uploads folder. On the laptop, WordPress saves new uploads in uploads/desk/YYYY/MM
 * instead of uploads/YYYY/MM, and the site repository tracks only uploads/desk/.
 *
 * Why: Hostinger's deployment replaces a folder that is new in the repository as a whole. A deploy
 * that brought uploads/2026/11 deleted the files WordPress had made there for an image uploaded on
 * the server (tested 22 Nov 2026). With Studio's images in uploads/desk/, a deploy never writes
 * into the folders WordPress uses on a server, so uploads made there (by a client) are safe.
 *
 * Servers have no Studio, so they keep WordPress's usual folders. Runtime needs nothing new: it
 * rewrites any address under /wp-content/uploads/ and imports whatever path a Media entry names.
 * Older uploads move with Content hub > Media > "Move N to uploads/desk" (Desk_Studio_Media::move).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Upload_Folder {

	const FOLDER = 'desk';

	/** The .gitignore line before this folder existed, and its replacement. */
	const OLD_RULE = "!/uploads/\n";
	const NEW_RULE = "!/uploads/\n/uploads/*\n!/uploads/desk/\n";

	public function register() {
		add_filter( 'upload_dir', array( $this, 'folder' ) );
	}

	/** uploads/2026/11 -> uploads/desk/2026/11 (also with "Organise by month" off: uploads/desk). */
	public function folder( array $dirs ) {
		if ( 0 === strpos( ltrim( (string) $dirs['subdir'], '/' ), self::FOLDER . '/' ) || '/' . self::FOLDER === $dirs['subdir'] ) {
			return $dirs;
		}

		$sub            = '/' . self::FOLDER . $dirs['subdir'];
		$dirs['path']   = $dirs['basedir'] . $sub;
		$dirs['url']    = $dirs['baseurl'] . $sub;
		$dirs['subdir'] = $sub;

		return $dirs;
	}

	/**
	 * The site repository tracks only uploads/desk/ once every older upload has moved. Changes the
	 * one line in a .gitignore Studio wrote; leaves a hand-made one alone.
	 */
	public function update_gitignore() {
		$file = WP_CONTENT_DIR . '/.gitignore';
		$text = is_file( $file ) ? (string) file_get_contents( $file ) : '';

		if ( '' === $text || false !== strpos( $text, '!/uploads/desk/' ) || false === strpos( $text, self::OLD_RULE ) ) {
			return false;
		}

		return false !== file_put_contents( $file, str_replace( self::OLD_RULE, self::NEW_RULE, $text ) );
	}
}
