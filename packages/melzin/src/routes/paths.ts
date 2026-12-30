// Where the commands' requests go on Melzin's server, for the server and the commands alike. The
// commands also read /__melzin/index.json (html.ts) and /__melzin/board.json (canvas/paths.ts).

/** Which Melzin answers: its version, root, config and process, for a command to find its project's. */
export const HEALTH_PATH = '/__melzin/health.json'
/** melzin check: POST the designs, and a line answers for each as it's checked (NDJSON). */
export const CHECK_PATH = '/__melzin/check'
/** melzin shot: POST a design, and a selector, for a PNG of it. */
export const SHOT_PATH = '/__melzin/shot'
/** melzin inspect: POST a design, and a selector, for its elements as rows. */
export const INSPECT_PATH = '/__melzin/inspect'
/** melzin catalog: what the views share. */
export const CATALOG_PATH = '/__melzin/catalog.json'
/** melzin check: what breaks the isolation rules, by file, in every view; POST stories, as `file:Export`, for their views only. */
export const RULES_PATH = '/__melzin/rules.json'
/** melzin check: the views, each with its stories, to know a view by its file. */
export const VIEWS_PATH = '/__melzin/views.json'
/** What a story file's view takes, by its types (`?file=src/Poll.stories.ts`), for its frames. */
export const TAKES_PATH = '/__melzin/takes.json'
/** melzin check --changed: POST the files changed, and it answers the story files and HTML designs they touch. */
export const CHANGED_PATH = '/__melzin/changed'
