import { Configuration } from './ConfigurationInterfaces';
import { Statics } from '../Statics';
import { OpenFormsSharedEnvironmentConfiguration } from './services/OpenFormsSharedEnvironmentConfiguration';

// This project only has a development environment: main deploys to gn-open-forms-dev.
export const developmentConfiguration: Configuration = {
  branch: 'main',
  environmentName: 'development',
  buildEnvironment: Statics.gnBuildEnvironment,
  deploymentEnvironment: Statics.gnOpenFormsDev,
  containerOperationalHours: {
    startHour: 8,
    endHour: 19,
    weekdaysOnly: true,
  },
  openFormsServices: [
    {
      id: 'stable',
      image: 'ghcr.io/open-formulieren/open-forms:all-extensions-4.0.10',
      listenerPriority: 10,
      redisDatabases: { cache: 0, celery: 1 },
      environment: {
        ...OpenFormsSharedEnvironmentConfiguration,
      },
    },
  ],
};
