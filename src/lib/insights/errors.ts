/** Prefix of the backend stats functions' own refusals (GraphQL code `data-exception`). */
const STATS_PREFIX = "support_stats: ";

/**
 * Status and message of a failed stats read. The functions refuse bad arguments with
 * `support_stats: <reason>` (invalid time zone, range too long…): a 400 with the reason alone.
 * Anything else (network, permissions, Hasura) stays a 500 with its message.
 */
export function statsFailure(message: string): { status: number; error: string } {
  return message.startsWith(STATS_PREFIX)
    ? { status: 400, error: message.slice(STATS_PREFIX.length) }
    : { status: 500, error: message };
}
