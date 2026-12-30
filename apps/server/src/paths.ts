import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * Directory where SuperTools keeps its SQLite database.
 *
 * - `SUPERTOOLS_DATA_DIR` overrides everything (useful for development/tests).
 * - macOS:   ~/Library/Application Support/SuperTools
 * - Windows: %LOCALAPPDATA%\SuperTools
 * - Other:   $XDG_DATA_HOME/SuperTools (or ~/.local/share/SuperTools)
 *
 * Keeping the database out of the repository and out of cloud-synced folders
 * avoids SQLite locking problems and accidental commits.
 */
export function getDataDir(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.SUPERTOOLS_DATA_DIR;
  if (override !== undefined && override.trim() !== '') {
    return resolve(override);
  }

  const home = homedir();

  if (process.platform === 'win32') {
    const localAppData = env.LOCALAPPDATA ?? join(home, 'AppData', 'Local');
    return join(localAppData, 'SuperTools');
  }

  if (process.platform === 'darwin') {
    return join(home, 'Library', 'Application Support', 'SuperTools');
  }

  const xdgDataHome = env.XDG_DATA_HOME ?? join(home, '.local', 'share');
  return join(xdgDataHome, 'SuperTools');
}
