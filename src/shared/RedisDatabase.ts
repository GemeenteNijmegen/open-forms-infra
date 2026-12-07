import { OpenFormsServiceConfiguration } from '../configuration/ConfigurationInterfaces';

/**
 * Rules for the logical Redis databases of the Open Forms services on the shared Redis.
 * Two services on the same database would read each other's cache and tasks, so each number may be used only once.
 */
export class RedisDatabase {
  // ElastiCache Redis has 16 logical databases: 0 to 15.
  static readonly COUNT = 16;

  /**
   * Throws a clear error for every database number that is out of range or used more than once, also within one service.
   */
  static assertValidList(services: Pick<OpenFormsServiceConfiguration, 'id' | 'redisDatabases'>[]): void {
    const usages = services.flatMap(service => [
      { user: `${service.id} (cache)`, database: service.redisDatabases.cache },
      { user: `${service.id} (celery)`, database: service.redisDatabases.celery },
    ]);
    for (const usage of usages) {
      if (!Number.isInteger(usage.database) || usage.database < 0 || usage.database >= RedisDatabase.COUNT) {
        throw new Error(`Redis database ${usage.database} of Open Forms service ${usage.user} must be a whole number from 0 to ${RedisDatabase.COUNT - 1}.`);
      }
    }
    for (const database of new Set(usages.map(usage => usage.database))) {
      const users = usages.filter(usage => usage.database === database).map(usage => usage.user);
      if (users.length > 1) {
        throw new Error(`Redis database ${database} is used more than once: ${users.join(', ')}.`);
      }
    }
  }
}
