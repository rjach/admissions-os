/**
 * Hosts a development script may write to: the developer's machine and the
 * `mongo` service in docker-compose.yml.
 */
const LOCAL_DATABASE_HOSTS = new Set(['localhost', '127.0.0.1', 'mongo']);
const MONGODB_PROTOCOL = 'mongodb:';

/**
 * Stops a development script that is pointed at anything but a local
 * database, so seed data never lands in a shared or production cluster.
 *
 * @param databaseUrl - DATABASE_URL
 * @throws Error when the URL is not a single local MongoDB host. The URL is
 *   never in the message: it can hold a password.
 */
export function assertLocalDatabase(databaseUrl: string): void {
  if (!URL.canParse(databaseUrl)) throw notLocal();
  const url = new URL(databaseUrl);
  // A replica-set list ("a:1,b:2") does not parse to one hostname, so it is refused.
  if (url.protocol !== MONGODB_PROTOCOL || !LOCAL_DATABASE_HOSTS.has(url.hostname)) {
    throw notLocal();
  }
}

const notLocal = () =>
  new Error('DATABASE_URL must point at localhost, 127.0.0.1 or the docker-compose mongo service.');
