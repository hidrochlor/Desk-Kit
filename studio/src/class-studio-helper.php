<?php
/**
 * The Claude terminal helper (helper/server.js): its status, and starting and stopping it from
 * Studio (Settings > Claude), so start-helper.cmd is no longer needed.
 *
 * Start: a hidden background process (PowerShell Start-Process) runs helper/run-hidden.cmd with
 * the full path of node.exe. It does not depend on the PHP process, so it keeps running.
 * Output goes to helper/helper.log. Windows only (Local on this laptop).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Helper {

	const AUTOSTART_OPTION = 'desk_studio_helper_autostart';

	private function dir() {
		return DESK_STUDIO_DIR . 'helper/';
	}

	private function token_data() {
		$file = $this->dir() . '.token';
		$data = is_file( $file ) ? json_decode( (string) file_get_contents( $file ), true ) : null;

		return is_array( $data ) && ! empty( $data['port'] ) && ! empty( $data['token'] ) ? $data : null;
	}

	/**
	 * Studio is shared by every site (a junction to the kit), and so is the helper. Its .token says
	 * which wp-content it serves; a helper started from another site is not this one's.
	 * A token without cwd (a helper from before this check) counts as this site's.
	 */
	private function serves_this_site( $data ) {
		if ( empty( $data['cwd'] ) ) {
			return true;
		}

		$norm = static fn( $dir ) => strtolower( rtrim( str_replace( '\\', '/', (string) $dir ), '/' ) );

		return $norm( $data['cwd'] ) === $norm( WP_CONTENT_DIR );
	}

	/** True when something answers on the helper's port. */
	private function answers( $port ) {
		$socket = @fsockopen( '127.0.0.1', (int) $port, $errno, $errstr, 0.4 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors

		if ( ! $socket ) {
			return false;
		}

		fclose( $socket );
		return true;
	}

	/**
	 * running: the helper answers (not just that its .token file is there).
	 */
	public function status() {
		$data    = $this->token_data();
		$running = $data && $this->serves_this_site( $data ) && $this->answers( $data['port'] );

		return array(
			'running'   => (bool) $running,
			'port'      => $running ? (int) $data['port'] : 0,
			'token'     => $running ? (string) $data['token'] : '',
			'autostart' => (bool) get_option( self::AUTOSTART_OPTION, false ),
			'log'       => $running ? '' : $this->log_tail(),
		);
	}

	public function set_autostart( $on ) {
		update_option( self::AUTOSTART_OPTION, (bool) $on, false );
		return $this->status();
	}

	/**
	 * Starts the helper if it is not running, and waits (up to ~10 s) until it answers.
	 *
	 * @return array|WP_Error Status.
	 */
	public function start() {
		if ( 'WIN' !== strtoupper( substr( PHP_OS, 0, 3 ) ) ) {
			return new WP_Error( 'desk_helper', 'Starting the helper from Studio works on Windows only. Run helper/start-helper.cmd.', array( 'status' => 501 ) );
		}

		// One start at a time: a second request (a click while the first start waits) waits here,
		// then finds the helper running instead of launching another one.
		$lock = fopen( $this->dir() . '.start-lock', 'c' ); // phpcs:ignore WordPress.WP.AlternativeFunctions

		if ( $lock ) {
			flock( $lock, LOCK_EX );
		}

		$result = $this->start_locked();

		if ( $lock ) {
			flock( $lock, LOCK_UN );
			fclose( $lock ); // phpcs:ignore WordPress.WP.AlternativeFunctions
		}

		return $result;
	}

	private function start_locked() {
		$status = $this->status();

		if ( $status['running'] ) {
			return $status;
		}

		// The helper runs, but for another site: stop it, this site gets its own.
		$data = $this->token_data();

		if ( $data && ! $this->serves_this_site( $data ) && $this->answers( $data['port'] ) ) {
			$this->stop();

			for ( $i = 0; $i < 20 && $this->answers( 7681 ); $i++ ) {
				usleep( 250000 );
			}
		}

		// Something already listens on the port but .token is missing. A current helper writes it
		// again within 3 s; an orphan (older helper) never does: stop it and start a fresh one.
		if ( $this->answers( 7681 ) ) {
			for ( $i = 0; $i < 20 && ! $this->token_data(); $i++ ) {
				usleep( 250000 );
			}

			if ( ! $this->token_data() ) {
				$this->kill( $this->pid_on_port( 7681 ) );

				for ( $i = 0; $i < 20 && $this->answers( 7681 ); $i++ ) {
					usleep( 250000 );
				}
			}
		}

		if ( ! $this->answers( 7681 ) ) {
			$node = $this->find_node();

			if ( ! $node ) {
				return new WP_Error( 'desk_helper', 'Node.js was not found. Install it from nodejs.org, then try again.', array( 'status' => 500 ) );
			}

			$this->launch( $node );
		}

		// The first run may install node-pty and ws first; wait a little longer then.
		$wait = is_dir( $this->dir() . 'node_modules' ) ? 10 : 90;

		set_time_limit( $wait + 30 );

		for ( $i = 0; $i < $wait * 4; $i++ ) {
			usleep( 250000 );
			$status = $this->status();

			if ( $status['running'] ) {
				return $status;
			}
		}

		return new WP_Error( 'desk_helper', 'The helper did not start. ' . $this->log_tail(), array( 'status' => 500 ) );
	}

	/** Runs helper/run-hidden.cmd hidden, independent of this PHP process. */
	private function launch( $node ) {

		// PowerShell sees: Start-Process -FilePath '<run-hidden.cmd>' -ArgumentList '"<node.exe>" "<wp-content>"' ...
		// (\" becomes " when powershell.exe reads its command line; paths may contain spaces).
		// The site's wp-content comes from WordPress, so the helper works when Studio is a
		// junction to a shared folder (walking up from the helper would land in that folder).
		$windows = static fn( $path ) => str_replace( '/', '\\', $path );
		$command = sprintf(
			'"%s" -NoProfile -NonInteractive -WindowStyle Hidden -Command "Start-Process -FilePath \'%s\' -ArgumentList \'\\"%s\\" \\"%s\\"\' -WorkingDirectory \'%s\' -WindowStyle Hidden"',
			$this->powershell(),
			$windows( $this->dir() . 'run-hidden.cmd' ),
			$windows( $node ),
			$windows( untrailingslashit( WP_CONTENT_DIR ) ),
			$windows( rtrim( $this->dir(), '/' ) )
		);

		pclose( popen( $command, 'r' ) ); // phpcs:ignore WordPress.WP.AlternativeFunctions
	}

	/**
	 * Stops the helper (and the claude it runs).
	 */
	public function stop() {
		$data = $this->token_data();
		$pid  = $data && ! empty( $data['pid'] ) ? (int) $data['pid'] : $this->pid_on_port( $data ? (int) $data['port'] : 7681 );

		$this->kill( $pid );

		// The helper on the port may not be the one .token names (an orphan without .token).
		$this->kill( $this->pid_on_port( $data ? (int) $data['port'] : 7681 ) );

		@unlink( $this->dir() . '.token' ); // phpcs:ignore WordPress.PHP.NoSilencedErrors

		return $this->status();
	}

	/** Ends a process and its children (/T), so claude stops too. */
	private function kill( $pid ) {
		if ( (int) $pid > 0 ) {
			shell_exec( '"' . $this->system32( 'taskkill.exe' ) . '" /PID ' . (int) $pid . ' /T /F 2>NUL' ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions
		}
	}

	/** A Windows tool by full path (Local's PHP may have no PATH). */
	private function system32( $exe ) {
		$root = (string) getenv( 'SystemRoot' );
		return ( $root ? $root : 'C:\\Windows' ) . '\\System32\\' . $exe;
	}

	/** Whoever listens on the port (a helper without .token). */
	private function pid_on_port( $port ) {
		$out = (string) shell_exec( '"' . $this->system32( 'NETSTAT.EXE' ) . '" -ano -p tcp 2>NUL' ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions

		if ( preg_match( '/127\.0\.0\.1:' . (int) $port . '\s+\S+\s+LISTENING\s+(\d+)/', $out, $match ) ) {
			return (int) $match[1];
		}

		return 0;
	}

	/** powershell.exe by full path (PATH may be empty in Local's PHP). */
	private function powershell() {
		$path = $this->system32( 'WindowsPowerShell\\v1.0\\powershell.exe' );

		return is_file( $path ) ? $path : 'powershell';
	}

	/** node.exe: on PATH, else where the installers put it. */
	private function find_node() {
		$found = trim( (string) shell_exec( '"' . $this->system32( 'where.exe' ) . '" node 2>NUL' ) ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions

		if ( $found ) {
			$first = strtok( $found, "\r\n" );

			if ( is_file( $first ) ) {
				return $first;
			}
		}

		// Local's PHP may run without PATH or ProgramFiles set, so fixed defaults come last.
		$env        = static fn( $name ) => (string) getenv( $name );
		$candidates = array(
			$env( 'ProgramFiles' ) . '\\nodejs\\node.exe',
			$env( 'ProgramFiles(x86)' ) . '\\nodejs\\node.exe',
			$env( 'LOCALAPPDATA' ) . '\\Programs\\nodejs\\node.exe',
			$env( 'NVM_SYMLINK' ) . '\\node.exe',
			'C:\\Program Files\\nodejs\\node.exe',
			'C:\\Program Files (x86)\\nodejs\\node.exe',
			'C:\\nvm4w\\nodejs\\node.exe',
		);

		foreach ( $candidates as $path ) {
			if ( '\\' !== $path[0] && is_file( $path ) ) {
				return $path;
			}
		}

		return '';
	}

	/** The last lines of helper.log, to show why it did not start. */
	private function log_tail() {
		$file = $this->dir() . 'helper.log';

		if ( ! is_file( $file ) ) {
			return '';
		}

		$lines = array_slice( preg_split( '/\r?\n/', trim( (string) file_get_contents( $file ) ) ), -4 );
		return implode( ' | ', $lines );
	}
}
