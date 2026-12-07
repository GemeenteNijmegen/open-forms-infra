import { RemovalPolicy, Tags } from 'aws-cdk-lib';
import { IVpc } from 'aws-cdk-lib/aws-ec2';
import { Cluster } from 'aws-cdk-lib/aws-ecs';
import { IDatabaseInstance } from 'aws-cdk-lib/aws-rds';
import { IHostedZone } from 'aws-cdk-lib/aws-route53';
import { Secret } from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';
import { OpenFormsServiceConfiguration } from '../configuration/ConfigurationInterfaces';
import { ServiceLoadBalancer } from '../constructs/LoadBalancer';
import { RedisInstance } from '../constructs/Redis';
import { AdditionalDatabase } from '../custom-resources/additional-database/AdditionalDatabase';
import { DatabaseProvider } from '../custom-resources/additional-database/DatabaseProvider';
import { ServiceId } from '../shared/ServiceId';
import { Statics } from '../Statics';

/**
 * Everything the Open Forms services share. Created once in MainStack and passed to every service.
 */
export interface OpenFormsPlatform {
  vpc: IVpc;
  /**
   * Public account hosted zone from dns-management.
   */
  publicHostedZone: IHostedZone;
  cluster: Cluster;
  loadBalancer: ServiceLoadBalancer;
  redis: RedisInstance;
  database: IDatabaseInstance;
  databaseProvider: DatabaseProvider;
}

export interface OpenFormsServiceProps {
  serviceConfiguration: OpenFormsServiceConfiguration;
  platform: OpenFormsPlatform;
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

    this.databaseCredentials = new Secret(this, 'database-credentials', {
      secretName: Statics.databaseCredentialsName(this.databaseName),
      description: `${props.serviceConfiguration.id}: database owner of the Open Forms service`,
      generateSecretString: {
        excludePunctuation: true,
        secretStringTemplate: JSON.stringify({ username: this.databaseName }),
        generateStringKey: 'password',
      },
    });

    // Disposable service: the database and its owner are dropped when the service is removed, unless dropDatabaseOnRemoval is false.
    const dropDatabase = props.serviceConfiguration.disposable && (props.serviceConfiguration.disposable.dropDatabaseOnRemoval ?? true);
    new AdditionalDatabase(this, 'database', {
      provider: props.platform.databaseProvider,
      dbUserCredentialsSecret: this.databaseCredentials,
      databaseName: this.databaseName,
      removalPolicy: dropDatabase ? RemovalPolicy.DESTROY : RemovalPolicy.RETAIN,
    });
  }
}
