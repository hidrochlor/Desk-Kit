<?php
/**
 * Runs git in the site repository (wp-content) for the Deploy panel.
 *
 * Local's PHP runs with almost no environment (no HOME, APPDATA or PATH to git). Git then cannot
 * find the user's name or the GitHub sign-in that VS Code and the Git Credential Manager already
 * stored in Windows. Each run gets that environment back. Git never asks for anything
 * (GIT_TERMINAL_PROMPT=0, GCM_INTERACTIVE=never): a missing sign-in fails with a message instead
 * of waiting for a window nobody sees.
 *
 * Output goes to temporary files, not pipes: on Windows, reading two pipes from PHP can stall.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Git {

	private $dir;
	private $git;
	private $env;

	public function __construct( $dir = WP_CONTENT_DIR ) {
		$this->dir = $dir;
	}

	/** The repository's folder (wp-content). */
	public function dir() {
		return $this->dir;
	}

	/**
	 * Runs git with these arguments.
	 *
	 * @param string[] $args    e.g. array( 'status', '--porcelain' ).
	 * @param int      $timeout Seconds before it is stopped.
	 * @param string   $stdin   Text git reads as input (git credential fill), or null.
	 * @return array { code: int, out: string, err: string }
	 */
	public function run( array $args, $timeout = 60, $stdin = null ) {
		$git = $this->binary();

		if ( ! $git ) {
			return array(
				'code' => 127,
				'out'  => '',
				'err'  => 'Git was not found. Install Git for Windows (git-scm.com).',
			);
		}

		return $this->exec( array_merge( array( $git ), $args ), $timeout, $stdin );
	}

	/** Like run(), but a failure becomes a WP_Error with git's own message. Returns the output. */
	public function must( array $args, $timeout = 60 ) {
		$result = $this->run( $args, $timeout );

		if ( 0 !== $result['code'] ) {
			$message = trim( $result['err'] ? $result['err'] : $result['out'] );
			return new WP_Error( 'desk_git', $message ? $message : 'git ' . $args[0] . ' failed.', array( 'status' => 500 ) );
		}

		return $result['out'];
	}

	/** Runs any program (php -l) with the same environment and timeout handling. */
	public function exec( array $command, $timeout = 60, $stdin = null ) {
		$out = tempnam( get_temp_dir(), 'dgo' );
		$err = tempnam( get_temp_dir(), 'dge' );
		$in  = null === $stdin ? null : tempnam( get_temp_dir(), 'dgi' );

		if ( $in ) {
			file_put_contents( $in, (string) $stdin );
		}

		$process = proc_open(
			$command,
			array(
				0 => array( 'file', $in ? $in : 'NUL', 'r' ),
				1 => array( 'file', $out, 'w' ),
				2 => array( 'file', $err, 'w' ),
			),
			$pipes,
			$this->dir,
			$this->env()
		);

		if ( ! is_resource( $process ) ) {
			return array(
				'code' => 126,
				'out'  => '',
				'err'  => 'Could not start ' . basename( $command[0] ) . '.',
			);
		}

		$end  = microtime( true ) + $timeout;
		$code = -1;

		while ( true ) {
			$status = proc_get_status( $process );

			if ( ! $status['running'] ) {
				$code = (int) $status['exitcode'];
				break;
			}

			if ( microtime( true ) > $end ) {
				shell_exec( '"' . $this->system32( 'taskkill.exe' ) . '" /PID ' . (int) $status['pid'] . ' /T /F 2>NUL' ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions
				$code = 124;
				break;
			}

			usleep( 50000 );
		}

		proc_close( $process );

		$result = array(
			'code' => $code,
			'out'  => (string) file_get_contents( $out ),
			'err'  => 124 === $code ? 'Stopped after ' . $timeout . ' s without an answer.' : (string) file_get_contents( $err ),
		);

		@unlink( $out ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		@unlink( $err ); // phpcs:ignore WordPress.PHP.NoSilencedErrors

		if ( $in ) {
			@unlink( $in ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}

		return $result;
	}

	/** git.exe: where Git for Windows installs it, else on PATH. */
	public function binary() {
		if ( null !== $this->git ) {
			return $this->git;
		}

		$env        = static fn( $name ) => (string) getenv( $name );
		$candidates = array(
			$env( 'ProgramFiles' ) . '\\Git\\cmd\\git.exe',
			'C:\\Program Files\\Git\\cmd\\git.exe',
			'C:\\Program Files (x86)\\Git\\cmd\\git.exe',
			$this->home_dir() . '\\AppData\\Local\\Programs\\Git\\cmd\\git.exe',
		);

		foreach ( $candidates as $path ) {
			if ( '\\' !== $path[0] && is_file( $path ) ) {
				return $this->git = $path;
			}
		}

		$found = trim( (string) shell_exec( '"' . $this->system32( 'where.exe' ) . '" git 2>NUL' ) ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions
		$first = $found ? strtok( $found, "\r\n" ) : '';

		return $this->git = ( $first && is_file( $first ) ? $first : '' );
	}

	/** The environment a normal Windows login gives git. */
	private function env() {
		if ( null !== $this->env ) {
			return $this->env;
		}

		$profile = $this->home_dir();
		$git_dir = $this->binary() ? dirname( dirname( $this->binary() ) ) : '';
		$root    = getenv( 'SystemRoot' ) ? getenv( 'SystemRoot' ) : 'C:\\Windows';
		$path    = array_filter(
			array(
				$git_dir ? $git_dir . '\\cmd' : '',
				$git_dir ? $git_dir . '\\mingw64\\bin' : '',
				$git_dir ? $git_dir . '\\usr\\bin' : '',
				$root . '\\System32',
				$root,
			)
		);

		$this->env = array(
			'SystemRoot'          => $root,
			'windir'              => $root,
			'SystemDrive'         => substr( $root, 0, 2 ),
			'ProgramFiles'        => getenv( 'ProgramFiles' ) ? getenv( 'ProgramFiles' ) : 'C:\\Program Files',
			'ProgramData'         => getenv( 'ProgramData' ) ? getenv( 'ProgramData' ) : 'C:\\ProgramData',
			'USERPROFILE'         => $profile,
			'HOMEDRIVE'           => substr( $profile, 0, 2 ),
			'HOMEPATH'            => substr( $profile, 2 ),
			// Git's own settings (name, email) live where the user's HOME points.
			'HOME'                => $this->user_variable( 'HOME', $profile ),
			'APPDATA'             => $profile . '\\AppData\\Roaming',
			'LOCALAPPDATA'        => $profile . '\\AppData\\Local',
			'TEMP'                => $profile . '\\AppData\\Local\\Temp',
			'TMP'                 => $profile . '\\AppData\\Local\\Temp',
			'USERNAME'            => getenv( 'USERNAME' ) ? getenv( 'USERNAME' ) : basename( $profile ),
			'COMPUTERNAME'        => (string) getenv( 'COMPUTERNAME' ),
			'Path'                => implode( ';', $path ),
			'GIT_TERMINAL_PROMPT' => '0',
			'GCM_INTERACTIVE'     => 'never',
			'LC_ALL'              => 'C',
		);

		return $this->env;
	}

	private function home_dir() {
		$profile = (string) getenv( 'USERPROFILE' );

		if ( $profile ) {
			return $profile;
		}

		return getenv( 'HOMEDRIVE' ) && getenv( 'HOMEPATH' ) ? getenv( 'HOMEDRIVE' ) . getenv( 'HOMEPATH' ) : 'C:\\Users\\' . getenv( 'USERNAME' );
	}

	/** A variable the user set in Windows (HKCU\Environment), else $default. */
	private function user_variable( $name, $default ) {
		$out = (string) shell_exec( '"' . $this->system32( 'reg.exe' ) . '" query HKCU\\Environment /v ' . $name . ' 2>NUL' ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions

		if ( preg_match( '/' . $name . '\s+REG_\w+\s+(.+)/i', $out, $match ) ) {
			$value = trim( $match[1] );
			return is_dir( $value ) ? $value : $default;
		}

		return $default;
	}

	private function system32( $exe ) {
		$root = (string) getenv( 'SystemRoot' );
		return ( $root ? $root : 'C:\\Windows' ) . '\\System32\\' . $exe;
	}
}
