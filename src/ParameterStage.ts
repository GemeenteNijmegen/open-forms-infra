import { PermissionsBoundaryAspect } from '@gemeentenijmegen/aws-constructs';
import { Aspects, Stack, StackProps, Stage, StageProps, Tags } from 'aws-cdk-lib';
import { Secret } from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';
import { Statics } from './Statics';

/**
 * Parameters and secrets that stacks in later stages import by name.
 * Runs as a separate pipeline stage before the infra stage.
 */
export class ParameterStage extends Stage {
  constructor(scope: Construct, id: string, props: StageProps) {
    super(scope, id, props);
    Tags.of(this).add('cdkManaged', 'yes');
    Tags.of(this).add('Project', Statics.projectName);
    Aspects.of(this).add(new PermissionsBoundaryAspect());

    new ParameterStack(this, 'stack', { description: 'Parameters and secrets used by the other stacks' });
  }
}

export class ParameterStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    new Secret(this, 'database-credentials', {
      description: 'Admin credentials for the database instance, only for creating databases and users',
      secretName: Statics._ssmDatabaseCredentials,
      generateSecretString: {
        excludePunctuation: true,
        secretStringTemplate: JSON.stringify({ username: 'open_forms_dba' }),
        generateStringKey: 'password',
      },
    });

    // Shared by all Open Forms services in this development environment. Changing it logs everyone out of every service.
    new Secret(this, 'open-forms-secret-key', {
      description: 'Django SECRET_KEY of all Open Forms services',
      secretName: Statics._ssmOpenFormsSecretKey,
      generateSecretString: {
        excludePunctuation: true,
      },
    });

    // Only for the first login on a new service: create personal accounts with it, then stop using it.
    new Secret(this, 'open-forms-superuser-credentials', {
      description: 'First superuser of every Open Forms service, only for the first login',
      secretName: Statics._ssmOpenFormsSuperuserCredentials,
      generateSecretString: {
        excludePunctuation: true,
        secretStringTemplate: JSON.stringify({ username: 'admin', email: 'devops@nijmegen.nl' }),
        generateStringKey: 'password',
      },
    });
  }
}
