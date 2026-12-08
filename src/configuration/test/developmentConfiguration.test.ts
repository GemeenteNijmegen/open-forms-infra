import { ListenerPriority } from '../../shared/ListenerPriority';
import { RedisDatabase } from '../../shared/RedisDatabase';
import { ServiceId } from '../../shared/ServiceId';
import { developmentConfiguration } from '../developmentConfiguration';

/**
 * Checks the real configuration. When a test here fails, fix developmentConfiguration.ts, not this test:
 * the same values would also stop the synth.
 */
describe('developmentConfiguration', () => {
  const services = developmentConfiguration.openFormsServices ?? [];
  const serviceIds = services.map(service => service.id);

  // Jest refuses test.each with an empty list, and a configuration without services is allowed.
  if (serviceIds.length > 0) {
    test.each(serviceIds)('service id \'%s\' is valid (if not: change the id in the configuration, not this test)', (id) => {
      expect(() => ServiceId.assertValid(id)).not.toThrow();
    });
  }

  test('all service ids are valid and each is used once (if not: change the id in the configuration, not this test)', () => {
    expect(() => ServiceId.assertValidList(serviceIds)).not.toThrow();
  });

  test('no service is called \'alb\': its host alb.<zone> is already the name of the load balancer', () => {
    expect(serviceIds).not.toContain('alb');
  });

  test('each service has its own valid listener priority (if not: change the configuration, not this test)', () => {
    expect(() => ListenerPriority.assertValidList(services)).not.toThrow();
  });

  test('each service has its own valid Redis databases (if not: change the configuration, not this test)', () => {
    expect(() => RedisDatabase.assertValidList(services)).not.toThrow();
  });
});
