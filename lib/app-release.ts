/**
 * How the database tells this app from an old copy of it.
 *
 * Every deploy Netlify ever made stays reachable at its own address and holds
 * the server's database key. An old copy runs old code, without the checks
 * added since. So every request made with that key says which release sent it,
 * and the database refuses one that is missing or too low
 * (require_current_app_release, 20261222130000).
 *
 * To shut out every copy older than today's: raise the number here and in the
 * edge function and scripts (the test names them), let the app and the function
 * go live, then raise the minimum in the database.
 * In that order, or the live app is refused too.
 *
 * The number is not a secret. It keeps old servers out, not people: nobody can
 * use it without the key.
 */
export const APP_RELEASE = 1;

export const releaseHeaders = { "x-app-release": String(APP_RELEASE) };
