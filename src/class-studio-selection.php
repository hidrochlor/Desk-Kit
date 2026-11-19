<?php
/**
 * The "currently selected" note for Claude: what Victor last clicked on the canvas or in the
 * Structure panel, written to plugins/desk-studio/.selection.md. Claude reads it when he says
 * "this" or "the selected element". Not tracked by Git.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Selection {

	const FILE = '.selection.md';

	public function path() {
		return DESK_STUDIO_DIR . self::FILE;
	}

	/**
	 * @param array $data page, template, file, line, cls, index, count, styles, stylesLine.
	 * @return bool|WP_Error
	 */
	public function write( array $data ) {
		$text  = fn( $key ) => isset( $data[ $key ] ) ? sanitize_text_field( (string) $data[ $key ] ) : '';
		$num   = fn( $key ) => isset( $data[ $key ] ) ? max( 0, (int) $data[ $key ] ) : 0;
		$cls   = $text( 'cls' );
		$count = max( 1, $num( 'count' ) );
		$lines = array(
			'# Selected in Desk Studio',
			'',
			'What Victor last selected on the canvas or in the Structure panel. Paths are relative to wp-content.',
			'',
		);

		$element = $cls ? '`.' . $cls . '`' : '(no class)';

		if ( $count > 1 ) {
			$element .= ' (copy ' . ( $num( 'index' ) + 1 ) . ' of ' . $count . ' on the page)';
		}

		$lines[] = '- Element: ' . $element;
		$lines[] = '- Page: ' . $text( 'page' ) . ' (`' . $text( 'template' ) . '`)';
		$lines[] = '- Markup: `' . $text( 'file' ) . '` line ' . $num( 'line' );

		if ( $text( 'styles' ) ) {
			$lines[] = '- Styles: `' . $text( 'styles' ) . '` ' . ( $num( 'stylesLine' ) ? 'line ' . $num( 'stylesLine' ) : '(no rule for this class yet)' );
		}

		$lines[] = '- Selected: ' . wp_date( 'Y-m-d H:i:s' );
		$lines[] = '';

		if ( false === file_put_contents( $this->path(), implode( "\n", $lines ) ) ) {
			return new WP_Error( 'desk_selection', 'Could not write the selection note.', array( 'status' => 500 ) );
		}

		return true;
	}
}
