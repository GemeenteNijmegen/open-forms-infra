import { GemeenteNijmegenVpc } from '@gemeentenijmegen/aws-constructs';
import { Stack, StackProps } from 'aws-cdk-lib';
import { SecurityGroup } from 'aws-cdk-lib/aws-ec2';
import { FileSystem } from 'aws-cdk-lib/aws-efs';
import { StringParameter } from 'aws-cdk-lib/aws-ssm';
import { Construct } from 'constructs';
import { Configurable } from './configuration/ConfigurationInterfaces';
import { Statics } from './Statics';

export interface StorageStackProps extends StackProps, Configurable { }

/**
 * Shared encrypted EFS file system, like Mijn Services.
 * Services import it from SSM and mount it through their own access point.
 */
export class StorageStack extends Stack {
  constructor(scope: Construct, id: string, props: StorageStackProps) {
    super(scope, id, props);

    const vpc = new GemeenteNijmegenVpc(this, 'vpc').vpc;
    const fileSystemSecurityGroup = new SecurityGroup(this, 'efs-security-group', {
      vpc,
      description: 'Access to the shared EFS file system',
    });

    // No AWS Backup plan, unlike Mijn Services: this environment only holds test data.
    const fileSystem = new FileSystem(this, 'efs-filesystem', {
      encrypted: true,
      vpc,
      securityGroup: fileSystemSecurityGroup,
      /**
       * Clients must mount with IAM through a mount target; Mijn Services allows anonymous access.
       * Each task that mounts this file system needs ClientMount and ClientWrite on its task role (grantReadWrite), otherwise it does not start.
       */
      allowAnonymousAccess: false,
    });

    new StringParameter(this, 'filesystem-arn', {
      parameterName: Statics._ssmFilesystemArn,
      stringValue: fileSystem.fileSystemArn,
    });
    new StringParameter(this, 'filesystem-security-group-id', {
      parameterName: Statics._ssmFilesystemSecurityGroupId,
      stringValue: fileSystemSecurityGroup.securityGroupId,
    });
  }
}
