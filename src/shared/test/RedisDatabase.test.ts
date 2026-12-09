import { RedisDatabase } from '../RedisDatabase';

describe('RedisDatabase', () => {
  test('accepts unique databases within the limits', () => {
    expect(() => RedisDatabase.assertValidList([
      { id: 'stable', redisDatabases: { cache: 0, celery: 1 } },
      { id: 'test-a', redisDatabases: { cache: 2, celery: RedisDatabase.COUNT - 1 } },
    ])).not.toThrow();
  });

  test.each([
    ['negative', -1],
    ['above the last database', RedisDatabase.COUNT],
    ['not a whole number', 1.5],
  ])('rejects a database that is %s', (_reason, celery) => {
    expect(() => RedisDatabase.assertValidList([{ id: 'stable', redisDatabases: { cache: 0, celery } }]))
      .toThrow('service stable (celery)');
  });

  test('rejects cache and celery on the same database', () => {
    expect(() => RedisDatabase.assertValidList([{ id: 'stable', redisDatabases: { cache: 0, celery: 0 } }]))
      .toThrow('Redis database 0 is used more than once: stable (cache), stable (celery)');
  });

  test('rejects a database used by two services', () => {
    expect(() => RedisDatabase.assertValidList([
      { id: 'stable', redisDatabases: { cache: 0, celery: 1 } },
      { id: 'test-a', redisDatabases: { cache: 1, celery: 2 } },
    ])).toThrow('Redis database 1 is used more than once: stable (celery), test-a (cache)');
  });
});
