/**
 * Public interface of the leaderboard subsystem.
 *
 * The integration layer (src/main.js) should import from here only:
 *
 *   import { createLeaderboard } from './leaderboard/index.js';
 *
 *   const board = createLeaderboard();           // window.localStorage by default
 *   board.add({ name: 'Ada', score: 42 });       // record a score
 *   board.list();                                // Top-10, score descending
 *   board.clear();                               // wipe the board
 *
 * Inject a custom storage (e.g. an in-memory stub under Node) via options:
 *
 *   createLeaderboard({ storage: myStorage });
 */
import { Leaderboard } from './Leaderboard.js';

export {
  Leaderboard,
  STORAGE_KEY,
  DEFAULT_LIMIT,
  DEFAULT_NAME,
  MAX_NAME_LENGTH,
} from './Leaderboard.js';

/**
 * Factory that returns a ready-to-use Leaderboard.
 * @param {ConstructorParameters<typeof Leaderboard>[0]} [options]
 * @returns {Leaderboard}
 */
export function createLeaderboard(options) {
  return new Leaderboard(options);
}

export default createLeaderboard;
