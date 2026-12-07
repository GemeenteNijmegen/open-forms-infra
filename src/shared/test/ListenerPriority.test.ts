import { ListenerPriority } from '../ListenerPriority';

describe('ListenerPriority', () => {
  test('accepts unique priorities within the limits', () => {
    expect(() => ListenerPriority.assertValidList([
      { id: 'stable', listenerPriority: ListenerPriority.MIN },
      { id: 'test-a', listenerPriority: ListenerPriority.MAX },
    ])).not.toThrow();
  });

  test.each([
    ['zero', 0],
    ['above the maximum', ListenerPriority.MAX + 1],
    ['not a whole number', 10.5],
  ])('rejects a priority that is %s', (_reason, listenerPriority) => {
    expect(() => ListenerPriority.assertValidList([{ id: 'stable', listenerPriority }])).toThrow('service \'stable\'');
  });

  test('rejects a priority used by two services', () => {
    expect(() => ListenerPriority.assertValidList([
      { id: 'stable', listenerPriority: 10 },
      { id: 'test-a', listenerPriority: 10 },
    ])).toThrow('Listener priority 10 is used by more than one Open Forms service: stable, test-a');
  });
});
