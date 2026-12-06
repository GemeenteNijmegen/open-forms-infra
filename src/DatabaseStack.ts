import { GemeenteNijmegenVpc } from '@gemeentenijmegen/aws-constructs';
import { CfnOutput, Stack, StackProps } from 'aws-cdk-lib';
import { Port, SecurityGroup } from 'aws-cdk-lib/aws-ec2';
import { Secret } from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';
import { Configurable } from './configuration/ConfigurationInterfaces';
import { Database } from './constructs/Database';
import { Statics } from './Statics';

export interface DatabaseStackProps extends StackProps, Configurable { }

/**
 * Shared PostgreSQL instance.
 * Requires the admin secret from the ParameterStage.
 */
export class DatabaseStack extends Stack {
  constructor(scope: Construct, id: string, props: DatabaseStackProps) {
    super(scope, id, props);

    const vpc = new GemeenteNijmegenVpc(this, 'vpc').vpc;
    const database = new Database(this, 'database', {
      databaseSecret: Secret.fromSecretNameV2(this, 'database-credentials', Statics._ssmDatabaseCredentials),
      vpc,
      databaseSnapshotRetentionDays: props.configuration.databaseSnapshotRetentionDays ?? 35,
    });

    // For CloudShell or other management tools that need to reach the database.
    const managementSecurityGroup = new SecurityGroup(this, 'database-management-sg', {
      securityGroupName: 'database-management',
      description: 'Allow database management tools to connect to the database',
      vpc,
    });
    database.db.connections.allowFrom(managementSecurityGroup, Port.tcp(5432));
    new CfnOutput(this, 'databaseManagementSecurityGroupId', { value: managementSecurityGroup.securityGroupId });
  }
}
