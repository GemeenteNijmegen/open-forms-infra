import { CustomResource, Duration, Tags } from 'aws-cdk-lib';
import { IVpc, Port, SecurityGroup, SubnetType } from 'aws-cdk-lib/aws-ec2';
import { ApplicationLogLevel } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { IDatabaseInstance } from 'aws-cdk-lib/aws-rds';
import { ISecret } from 'aws-cdk-lib/aws-secretsmanager';
import { Provider } from 'aws-cdk-lib/custom-resources';
import { Construct } from 'constructs';
import { DatabaseCustomResourceFunction } from './databaseCustomResource-function';

export interface DatabaseProviderProps {
  readonly instance: IDatabaseInstance;
  /**
   * Secret with { username, password } of the admin user, used to create and drop databases and their owners.
   */
  readonly adminCredentialsSecret: ISecret;
  readonly vpc: IVpc;
}

/**
 * Creates and drops the databases of all services on the shared RDS instance. Create it once per stack.
 *
 * One provider for all databases instead of one per database: the number of Lambdas and log groups stays the same,
 * however many services there are. The database name and owner secret therefore come with each event, not from environment variables.
 * Do not rename this construct after deployment: a new service token replaces every database resource,
 * and removing the old resource drops the database of a disposable service. See README.md.
 */
export class DatabaseProvider extends Construct {
  readonly serviceToken: string;
  private readonly handler: DatabaseCustomResourceFunction;
  private lastDatabase?: CustomResource;

  constructor(scope: Construct, id: string, props: DatabaseProviderProps) {
    super(scope, id);
    Tags.of(this).add('Component', 'database-provisioning');

    // One log group for the handler and the framework Lambda, so one place shows the event and what the handler did.
    const logGroup = new LogGroup(this, 'logs', { retention: RetentionDays.ONE_MONTH });

    // One security group for both Lambdas, with a readable description instead of the generated one.
    const securityGroup = new SecurityGroup(this, 'security-group', {
      vpc: props.vpc,
      description: 'Database provider Lambdas of the Open Forms services',
    });

    this.handler = new DatabaseCustomResourceFunction(this, 'handler', {
      description: 'Creates and drops the databases of the Open Forms services on the shared RDS instance',
      logGroup,
      timeout: Duration.minutes(5),
      vpc: props.vpc,
      vpcSubnets: { subnetType: SubnetType.PRIVATE_WITH_EGRESS },
      securityGroups: [securityGroup],
      environment: {
        ADMIN_CREDENTIALS_ARN: props.adminCredentialsSecret.secretArn,
        DB_HOST: props.instance.instanceEndpoint.hostname,
        DB_PORT: props.instance.instanceEndpoint.port.toString(),
        DB_ADMIN_DATABASE: 'postgres',
        // Set to DEBUG or TRACE in the console while investigating: TRACE logs the full event and every SQL statement.
        POWERTOOLS_LOG_LEVEL: 'INFO',
      },
    });
    props.instance.connections.allowFrom(this.handler.connections, Port.tcp(props.instance.instanceEndpoint.port),
      'Database provider of the Open Forms services');
    props.adminCredentialsSecret.grantRead(this.handler);

    const provider = new Provider(this, 'provider', {
      onEventHandler: this.handler,
      logGroup,
      frameworkLambdaLoggingLevel: ApplicationLogLevel.INFO,
      vpc: props.vpc,
      vpcSubnets: { subnetType: SubnetType.PRIVATE_WITH_EGRESS },
      securityGroups: [securityGroup],
    });
    this.serviceToken = provider.serviceToken;
  }

  /**
   * Lets the handler read the owner secret, and creates the databases one after another:
   * parallel CREATE DATABASE statements can fail because they copy the same template database.
   */
  register(database: CustomResource, ownerSecret: ISecret) {
    ownerSecret.grantRead(this.handler);
    if (this.lastDatabase) {
      database.node.addDependency(this.lastDatabase);
    }
    this.lastDatabase = database;
  }
}
