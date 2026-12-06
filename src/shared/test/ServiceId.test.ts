import { ServiceId } from '../ServiceId';

describe('ServiceId', () => {
  test.each(['stable', 'preview', '4-0-1-ondertekenen', 'a', 'x'.repeat(ServiceId.MAX_LENGTH)])('accepts %s', (id) => {
    expect(() => ServiceId.assertValid(id)).not.toThrow();
  });

  test.each([
    ['empty', ''],
    ['too long', 'x'.repeat(ServiceId.MAX_LENGTH + 1)],
    ['uppercase', 'Stable'],
    ['underscore', 'test_a'],
    ['dot', 'test.a'],
    ['space', 'test a'],
    ['leading hyphen', '-test'],
    ['trailing hyphen', 'test-'],
  ])('rejects %s', (_reason, id) => {
    expect(() => ServiceId.assertValid(id)).toThrow(`'${id}'`);
  });

  test('rejects an id used twice', () => {
    expect(() => ServiceId.assertValidList(['stable', 'test-a', 'stable'])).toThrow('used more than once: stable');
  });

  test('accepts a list of unique valid ids', () => {
    expect(() => ServiceId.assertValidList(['stable', 'test-a'])).not.toThrow();
  });

  test('database name replaces hyphens with underscores', () => {
    expect(ServiceId.toDatabaseName('stable')).toBe('open_forms_stable');
    expect(ServiceId.toDatabaseName('4-0-1-ondertekenen')).toBe('open_forms_4_0_1_ondertekenen');
  });

  test('database name of the longest id fits in PostgreSQL', () => {
    expect(ServiceId.toDatabaseName('x'.repeat(ServiceId.MAX_LENGTH))).toHaveLength(63);
  });
});
