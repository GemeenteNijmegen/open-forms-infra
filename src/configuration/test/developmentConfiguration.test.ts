import { ServiceId } from '../../shared/ServiceId';
import { developmentConfiguration } from '../developmentConfiguration';

/**
 * Checks the real configuration. When a test here fails, fix the service id in developmentConfiguration.ts, not this test:
 * the same id would also stop the synth and break the AWS resources of that service.
 */
describe('developmentConfiguration', () => {
  const serviceIds = (developmentConfiguration.openFormsServices ?? []).map(service => service.id);

  // Jest refuses test.each with an empty list, and a configuration without services is allowed.
  if (serviceIds.length > 0) {
    test.each(serviceIds)('service id \'%s\' is valid (if not: change the id in the configuration, not this test)', (id) => {
      expect(() => ServiceId.assertValid(id)).not.toThrow();
    });
  }

  test('all service ids are valid and each is used once (if not: change the id in the configuration, not this test)', () => {
    expect(() => ServiceId.assertValidList(serviceIds)).not.toThrow();
  });
});
