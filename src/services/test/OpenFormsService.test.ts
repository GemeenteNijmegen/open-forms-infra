import { App, Validations } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { OpenFormsServiceConfiguration } from '../../configuration/ConfigurationInterfaces';
import { developmentConfiguration } from '../../configuration/developmentConfiguration';
import { MainStack } from '../../MainStack';
import { ServiceId } from '../../shared/ServiceId';

/**
 * The removal policy decides whether a database is dropped when its service is removed from the configuration.
 * A mistake here drops data, and only shows when it is too late.
 */
describe('When a service is removed from the configuration', () => {
  // Required settings, with a listener priority and Redis databases of its own per service; the values do not matter here.
  const requiredSettings = (index: number) => ({
    image: 'ghcr.io/open-formulieren/open-forms:all-extensions-4.0.10',
    environment: {},
    listenerPriority: 10 + index,
    redisDatabases: { cache: 2 * index, celery: 2 * index + 1 },
  });
  const cases: [string, OpenFormsServiceConfiguration, string][] = [
    ['a permanent service like stable keeps its database', { id: 'stable', ...requiredSettings(0) }, 'retain'],
    ['a disposable service loses its database', { id: 'test-a', ...requiredSettings(1), disposable: {} }, 'destroy'],
    ['a disposable service with dropDatabaseOnRemoval false keeps its database',
      { id: 'test-b', ...requiredSettings(2), disposable: { dropDatabaseOnRemoval: false } }, 'retain'],
  ];

  const stack = new MainStack(new App(), 'stack', {
    env: developmentConfiguration.deploymentEnvironment,
    configuration: { ...developmentConfiguration, openFormsServices: cases.map(([, service]) => service) },
  });
  // Same as cfn-lint in CI (-i W2001): the landingzone VPC construct imports parameters this stack does not use.
  Validations.of(stack).acknowledge({ id: 'CloudFormation-Validate::W2001', reason: 'Unused landingzone VPC parameters' });
  const databases = Object.values(Template.fromStack(stack).findResources('Custom::AdditionalDatabase'));

  test.each(cases)('%s', (_title, service, expectedRemovalPolicy) => {
    const database = databases.find(resource => resource.Properties.DatabaseName === ServiceId.toDatabaseName(service.id));
    expect(database?.Properties.RemovalPolicy).toBe(expectedRemovalPolicy);
  });
});
