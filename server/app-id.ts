/** The value .env.example ships with. The server refuses to start with it (no token could ever match). */
export const PLACEHOLDER_APP_ID = 'app_replace_me';

/** A one-line fix when HANA_APP_ID is still the placeholder, else null. Pure, so it is unit-tested. */
export function placeholderAppIdProblem(appId: string): string | null {
  return appId.trim() === PLACEHOLDER_APP_ID
    ? 'HANA_APP_ID is still app_replace_me: put your app ID (app_…, from Journear\'s email) in .env.local, or run npm run setup.'
    : null;
}
