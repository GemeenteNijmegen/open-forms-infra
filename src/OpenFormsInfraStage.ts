import { PermissionsBoundaryAspect } from '@gemeentenijmegen/aws-constructs';
import { Aspects, Stage, StageProps, Tags } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { CloudFrontCertificateStack } from './CloudFrontCertificateStack';
import { Configurable } from './configuration/ConfigurationInterfaces';
import { DatabaseStack } from './DatabaseStack';
import { MainStack } from './MainStack';
import { Statics } from './Statics';
import { StorageStack } from './StorageStack';

export interface OpenFormsInfraStageProps extends StageProps, Configurable { }

export class OpenFormsInfraStage extends Stage {
  constructor(scope: Construct, id: string, props: OpenFormsInfraStageProps) {
    super(scope, id, props);
    Tags.of(this).add('cdkManaged', 'yes');
    Tags.of(this).add('Project', Statics.projectName);
    Aspects.of(this).add(new PermissionsBoundaryAspect());

    const cloudFrontCertificateStack = new CloudFrontCertificateStack(this, 'cloudfront-certificate', {
      env: {
        account: props.configuration.deploymentEnvironment.account,
        region: 'us-east-1',
      },
      hostedZoneRegion: props.configuration.deploymentEnvironment.region,
      description: 'Wildcard certificate for CloudFront',
    });

    const databaseStack = new DatabaseStack(this, 'database', {
      env: props.configuration.deploymentEnvironment,
      configuration: props.configuration,
      description: 'Shared PostgreSQL instance',
    });

    const storageStack = new StorageStack(this, 'storage-stack', {
      env: props.configuration.deploymentEnvironment,
      configuration: props.configuration,
      description: 'Shared EFS file system',
    });

    const mainStack = new MainStack(this, 'stack', {
      env: props.configuration.deploymentEnvironment,
      configuration: props.configuration,
      description: 'Container platform (Fargate cluster, internal load balancer, Redis) and Open Forms services',
    });
    mainStack.addStackDependency(databaseStack, 'Open Forms services import the database through SSM');
    mainStack.addStackDependency(storageStack, 'Open Forms services import the file system through SSM');
    mainStack.addStackDependency(cloudFrontCertificateStack, 'CloudFront distributions import the certificate through SSM in us-east-1');
  }
}
