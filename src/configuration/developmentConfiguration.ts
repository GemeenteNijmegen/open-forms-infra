import { Configuration } from './ConfigurationInterfaces';
import { Statics } from '../Statics';

// This project only has a development environment: main deploys to gn-open-forms-dev.
export const developmentConfiguration: Configuration = {
  branch: 'main',
  environmentName: 'development',
  buildEnvironment: Statics.gnBuildEnvironment,
  deploymentEnvironment: Statics.gnOpenFormsDev,
  openFormsServices: [
    { id: 'stable', listenerPriority: 10, redisDatabases: { cache: 0, celery: 1 } },
  ],
};
