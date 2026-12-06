import { CustomResource, RemovalPolicy } from 'aws-cdk-lib';
import { ISecret } from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';
import { DatabaseProvider } from './DatabaseProvider';

export interface AdditionalDatabaseProps {
  readonly provider: DatabaseProvider;
  /**
   * Secret with { username, password } of the owner of the new database.
   */
  readonly dbUserCredentialsSecret: ISecret;
  /**
   * Name of the database. Letters, digits, underscores and hyphens.
   */
  readonly databaseName: string;
  /**
   * DESTROY drops the database and its owner when this resource is deleted; RETAIN keeps them.
   * The value of the last deployment is used at deletion.
   * @default RemovalPolicy.RETAIN
   */
  readonly removalPolicy?: RemovalPolicy;
  /**
   * Raise to run the handler again without other changes, for example to recreate a database that was dropped by hand.
   * @default 1
   */
  readonly revision?: number;
}

/**
 * Database with its own owner on the shared RDS instance, created by the shared database provider. See README.md.
 */
export class AdditionalDatabase extends Construct {
  readonly databaseName: string;

  constructor(scope: Construct, id: string, props: AdditionalDatabaseProps) {
    super(scope, id);
    this.databaseName = props.databaseName;

    const resource = new CustomResource(this, 'resource', {
      serviceToken: props.provider.serviceToken,
      resourceType: 'Custom::AdditionalDatabase',
      properties: {
        // A different name is a new physical resource: CloudFormation creates the new database and deletes the old resource.
        DatabaseName: props.databaseName,
        UserSecretArn: props.dbUserCredentialsSecret.secretArn,
        RemovalPolicy: props.removalPolicy ?? RemovalPolicy.RETAIN,
        Revision: props.revision ?? 1,
      },
    });
    props.provider.register(resource, props.dbUserCredentialsSecret);
  }
}
