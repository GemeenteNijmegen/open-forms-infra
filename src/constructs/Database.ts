import { Duration } from 'aws-cdk-lib';
import { InstanceClass, InstanceSize, InstanceType, IVpc, SubnetType } from 'aws-cdk-lib/aws-ec2';
import { DatabaseInstance, DatabaseInstanceEngine, PostgresEngineVersion } from 'aws-cdk-lib/aws-rds';
import { ISecret } from 'aws-cdk-lib/aws-secretsmanager';
import { StringParameter } from 'aws-cdk-lib/aws-ssm';
import { Construct } from 'constructs';
import { Statics } from '../Statics';

export interface DatabaseProps {
  vpc: IVpc;
  databaseSecret: ISecret;
  databaseSnapshotRetentionDays: number;
}

export class Database extends Construct {

  readonly db: DatabaseInstance;

  constructor(scope: Construct, id: string, props: DatabaseProps) {
    super(scope, id);

    this.db = new DatabaseInstance(this, 'db-instance', {
      /**
       * Full version because cfn-lint rejects a major-only version; 17.9 is the latest 17 in aws-cdk-lib.
       * RDS applies newer minor versions automatically, update this value when that happens.
       * Same major version as KCC and Mijn Services. Open Forms CI only tests PostgreSQL 15, 18 is not tested with Open Forms yet.
       * A later upgrade to a higher major version is possible, a downgrade is not.
       */
      engine: DatabaseInstanceEngine.postgres({ version: PostgresEngineVersion.VER_17_9 }),
      allowMajorVersionUpgrade: true,
      // Smallest instance possible to start with
      instanceType: InstanceType.of(InstanceClass.T3, InstanceSize.MICRO),
      allocatedStorage: 20,
      maxAllocatedStorage: 100,
      credentials: {
        username: props.databaseSecret.secretValueFromJson('username').toString(),
        password: props.databaseSecret.secretValueFromJson('password'),
      },
      vpc: props.vpc,
      // Not used by the applications, each Open Forms instance gets its own database.
      databaseName: 'postgres',
      /**
       * Encrypted with the AWS managed key (aws/rds), not with an own KMS key like KCC and Mijn Services.
       * This environment only holds test data and snapshots are not shared with other accounts, so an own key adds cost without use.
       */
      storageEncrypted: true,
      vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
      parameters: {
        /**
         * Only accept SSL connections. This is the RDS default since PostgreSQL 15; set explicitly so it can be turned off by changing this value.
         * Open Forms and psql connect through libpq, which uses SSL when the server requires it. KCC and Mijn Services set this to 0.
         */
        'rds.force_ssl': '1',
      },
      deletionProtection: true,
      backupRetention: Duration.days(props.databaseSnapshotRetentionDays),
    });

    new StringParameter(this, 'db-arn', { parameterName: Statics._ssmDatabaseArn, stringValue: this.db.instanceArn });
    new StringParameter(this, 'db-endpoint', { parameterName: Statics._ssmDatabaseHostname, stringValue: this.db.instanceEndpoint.hostname });
    new StringParameter(this, 'db-port', { parameterName: Statics._ssmDatabasePort, stringValue: this.db.instanceEndpoint.port.toString() });
    new StringParameter(this, 'db-security-group', {
      parameterName: Statics._ssmDatabaseSecurityGroup,
      stringValue: this.db.connections.securityGroups[0].securityGroupId,
    });
  }
}
