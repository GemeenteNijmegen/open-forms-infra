import { RemovalPolicy, Tags } from 'aws-cdk-lib';
import { Secret } from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';
import { OpenFormsServiceConfiguration } from '../configuration/ConfigurationInterfaces';
import { AdditionalDatabase } from '../custom-resources/additional-database/AdditionalDatabase';
import { DatabaseProvider } from '../custom-resources/additional-database/DatabaseProvider';
import { ServiceId } from '../shared/ServiceId';

export interface OpenFormsServiceProps {
  serviceConfiguration: OpenFormsServiceConfiguration;
  databaseProvider: DatabaseProvider;
}

/**
 * One Open Forms service on the shared platform: its own database and database owner.
 */
export class OpenFormsService extends Construct {
  readonly databaseName: string;
  readonly databaseCredentials: Secret;

  constructor(scope: Construct, id: string, props: OpenFormsServiceProps) {
    super(scope, id);
    // Selects all resources of one service in the console, for example its log groups.
    Tags.of(this).add('OpenFormsService', props.serviceConfiguration.id);

    this.databaseName = ServiceId.toDatabaseName(props.serviceConfiguration.id);

    // No fixed secret name: only this service uses it, and a disposable service can be created again with the same id.
    this.databaseCredentials = new Secret(this, 'database-credentials', {
      description: `Database owner of Open Forms service ${props.serviceConfiguration.id}`,
      generateSecretString: {
        excludePunctuation: true,
        secretStringTemplate: JSON.stringify({ username: this.databaseName }),
        generateStringKey: 'password',
      },
    });

    // Disposable service: the database and its owner are dropped when the service is removed, unless dropDatabaseOnRemoval is false.
    const dropDatabase = props.serviceConfiguration.disposable && (props.serviceConfiguration.disposable.dropDatabaseOnRemoval ?? true);
    new AdditionalDatabase(this, 'database', {
      provider: props.databaseProvider,
      dbUserCredentialsSecret: this.databaseCredentials,
      databaseName: this.databaseName,
      removalPolicy: dropDatabase ? RemovalPolicy.DESTROY : RemovalPolicy.RETAIN,
    });
  }
}
