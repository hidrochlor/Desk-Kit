<?php
/**
 * Cleans an SVG file so it is safe to serve from the Media Library.
 *
 * An SVG is XML and can carry scripts, event handlers, links to other sites and entity tricks.
 * This keeps only a known-safe list of drawing elements and attributes (an allow-list) and
 * throws away everything else. Links may only point inside the file (#id).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Svg_Sanitizer {

	const SVG_NS = 'http://www.w3.org/2000/svg';

	/** Elements kept (lower case). Everything else is removed with its contents. */
	const ELEMENTS = array(
		'svg', 'g', 'defs', 'symbol', 'use', 'title', 'desc', 'metadata',
		'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
		'text', 'tspan', 'textpath',
		'lineargradient', 'radialgradient', 'stop', 'pattern',
		'clippath', 'mask', 'marker',
		'filter', 'feblend', 'fecolormatrix', 'fecomponenttransfer', 'fecomposite', 'fedropshadow',
		'feflood', 'fefunca', 'fefuncb', 'fefuncg', 'fefuncr', 'fegaussianblur', 'femerge',
		'femergenode', 'femorphology', 'feoffset',
	);

	/** Attributes kept (lower case). Anything starting with "on" never is. */
	const ATTRIBUTES = array(
		'id', 'class', 'style', 'width', 'height', 'viewbox', 'preserveaspectratio', 'version',
		'x', 'y', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'fx', 'fy', 'dx', 'dy',
		'd', 'points', 'pathlength', 'transform', 'opacity', 'display', 'visibility', 'color',
		'fill', 'fill-opacity', 'fill-rule', 'clip-rule', 'clip-path', 'mask', 'filter',
		'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit',
		'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity', 'vector-effect',
		'offset', 'stop-color', 'stop-opacity',
		'gradientunits', 'gradienttransform', 'spreadmethod',
		'clippathunits', 'maskunits', 'maskcontentunits',
		'patternunits', 'patterncontentunits', 'patterntransform',
		'markerwidth', 'markerheight', 'markerunits', 'refx', 'refy', 'orient',
		'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor',
		'dominant-baseline', 'letter-spacing', 'word-spacing', 'text-decoration',
		'in', 'in2', 'result', 'mode', 'values', 'type', 'operator', 'k1', 'k2', 'k3', 'k4',
		'stddeviation', 'radius', 'flood-color', 'flood-opacity', 'tablevalues', 'slope',
		'intercept', 'amplitude', 'exponent',
		'role', 'aria-label', 'aria-hidden', 'aria-labelledby', 'aria-describedby', 'focusable',
		'href', 'xlink:href', 'xml:space',
	);

	/**
	 * @param string $svg The file's text.
	 * @return string|WP_Error The cleaned SVG, or why it was refused.
	 */
	public function clean( $svg ) {
		$svg = (string) $svg;

		if ( "\x1f\x8b" === substr( $svg, 0, 2 ) ) {
			return new WP_Error( 'desk_svg', 'Compressed SVG (.svgz) files are not allowed.' );
		}

		// Entities and DTDs are how XML attacks work (external files, "billion laughs").
		if ( preg_match( '/<!DOCTYPE|<!ENTITY/i', $svg ) ) {
			return new WP_Error( 'desk_svg', 'This SVG contains a DOCTYPE or ENTITY and was refused.' );
		}

		$previous = libxml_use_internal_errors( true );
		$dom      = new DOMDocument();
		$loaded   = $dom->loadXML( $svg, LIBXML_NONET );

		libxml_clear_errors();
		libxml_use_internal_errors( $previous );

		$root = $loaded ? $dom->documentElement : null;

		if ( ! $root || 'svg' !== strtolower( $root->localName ) ) {
			return new WP_Error( 'desk_svg', 'This file is not a valid SVG.' );
		}

		$this->clean_element( $root );

		// Comments and processing instructions anywhere in the file.
		$xpath = new DOMXPath( $dom );

		foreach ( iterator_to_array( $xpath->query( '//comment() | //processing-instruction()' ) ) as $node ) {
			$node->parentNode->removeChild( $node );
		}

		return $dom->saveXML( $root );
	}

	private function clean_element( DOMElement $element ) {
		// Attributes first (copy the list: removing while looping skips items).
		foreach ( iterator_to_array( $element->attributes ) as $attribute ) {
			if ( ! $this->attribute_ok( $attribute ) ) {
				$element->removeAttributeNode( $attribute );
			}
		}

		foreach ( iterator_to_array( $element->childNodes ) as $child ) {
			if ( $child instanceof DOMElement ) {
				$namespace = $child->namespaceURI;

				if ( ( null !== $namespace && self::SVG_NS !== $namespace ) || ! in_array( strtolower( $child->localName ), self::ELEMENTS, true ) ) {
					$element->removeChild( $child );
					continue;
				}

				$this->clean_element( $child );
			} elseif ( $child instanceof DOMCdataSection ) {
				$element->removeChild( $child );
			}
		}
	}

	private function attribute_ok( DOMAttr $attribute ) {
		$name  = strtolower( $attribute->nodeName );
		$value = trim( (string) $attribute->value );

		if ( 0 === strpos( $name, 'on' ) || ! in_array( $name, self::ATTRIBUTES, true ) ) {
			return false;
		}

		// Links only to something inside this file.
		if ( 'href' === $name || 'xlink:href' === $name ) {
			return 0 === strpos( $value, '#' );
		}

		$lower = strtolower( preg_replace( '/\s+/', '', $value ) );

		if ( false !== strpos( $lower, 'javascript:' ) || false !== strpos( $lower, 'expression(' ) || false !== strpos( $lower, '@import' ) ) {
			return false;
		}

		// url(...) only to something inside this file: url(#id).
		if ( preg_match_all( '/url\(([^)]*)\)/', $lower, $matches ) ) {
			foreach ( $matches[1] as $target ) {
				if ( 0 !== strpos( trim( $target, '\'"' ), '#' ) ) {
					return false;
				}
			}
		}

		return true;
	}
}
