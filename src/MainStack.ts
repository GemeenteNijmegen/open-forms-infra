import { GemeenteNijmegenVpc } from '@gemeentenijmegen/aws-constructs';
import { Stack, StackProps, Token } from 'aws-cdk-lib';
import { SecurityGroup } from 'aws-cdk-lib/aws-ec2';
import { FileSystem } from 'aws-cdk-lib/aws-efs';
import { DatabaseInstance } from 'aws-cdk-lib/aws-rds';
import { HostedZone } from 'aws-cdk-lib/aws-route53';
import { Secret } from 'aws-cdk-lib/aws-secretsmanager';
import { StringParameter } from 'aws-cdk-lib/aws-ssm';
import { Construct } from 'constructs';
import { Configurable } from './configuration/ConfigurationInterfaces';
import { ContainerPlatform } from './constructs/ContainerPlatform';
import { OperatingHourEnforcer } from './constructs/operating-hours/OperatingHourEnforcer';
import { DatabaseProvider } from './custom-resources/additional-database/DatabaseProvider';
import { OpenFormsPlatform, OpenFormsService } from './services/OpenFormsService';
import { ListenerPriority } from './shared/ListenerPriority';
import { RedisDatabase } from './shared/RedisDatabase';
import { ServiceId } from './shared/ServiceId';
import { Statics } from './Statics';

export interface MainStackProps extends StackProps, Configurable { }

/**
 * Container platform shared by the Open Forms services, and the services themselves.
 * Requires the database and storage stacks, imported through SSM, and the secrets of the parameter stage.
 */
export class MainStack extends Stack {
  constructor(scope: Construct, id: string, props: MainStackProps) {
    super(scope, id, props);

    const vpc = new GemeenteNijmegenVpc(this, 'vpc').vpc;
    const publicHostedZone = this.importPublicHostedZone();
    const containerPlatform = new ContainerPlatform(this, 'containers', {
      vpc,
      publicHostedZone,
    });
    if (props.configuration.containerOperationalHours) {
      new OperatingHourEnforcer(this, 'operating-hours', {
        cluster: containerPlatform.cluster,
        operatingHours: props.configuration.containerOperationalHours,
      });
    }

    const database = this.importDatabase();
    const databaseProvider = new DatabaseProvider(this, 'database-provider', {
      instance: database,
      adminCredentialsSecret: Secret.fromSecretNameV2(this, 'database-admin-credentials', Statics._ssmDatabaseCredentials),
      vpc,
    });

    const platform: OpenFormsPlatform = {
      vpc,
      publicHostedZone,
      cluster: containerPlatform.cluster,
      loadBalancer: containerPlatform.loadBalancer,
      wildcardCertificate: containerPlatform.wildcardCertificate,
      redis: containerPlatform.redisInstance,
      database,
      databaseProvider,
      fileSystem: this.importFileSystem(),
    };

    const serviceConfigurations = props.configuration.openFormsServices ?? [];
    ServiceId.assertValidList(serviceConfigurations.map(service => service.id));
    ListenerPriority.assertValidList(serviceConfigurations);
    RedisDatabase.assertValidList(serviceConfigurations);
    // Own scope for the services: a service id can never clash with the other constructs of this stack.
    const services = new Construct(this, 'services');
    for (const serviceConfiguration of serviceConfigurations) {
      new OpenFormsService(services, serviceConfiguration.id, { serviceConfiguration, platform });
    }
  }

  private importPublicHostedZone() {
    return HostedZone.fromHostedZoneAttributes(this, 'hostedzone', {
      hostedZoneId: StringParameter.valueForStringParameter(this, Statics.ssmAccountHostedZoneId),
      zoneName: StringParameter.valueForStringParameter(this, Statics.ssmAccountHostedZoneName),
    });
  }

  private importFileSystem() {
    return FileSystem.fromFileSystemAttributes(this, 'filesystem', {
      fileSystemArn: StringParameter.valueForStringParameter(this, Statics._ssmFilesystemArn),
      securityGroup: SecurityGroup.fromSecurityGroupId(this, 'filesystem-security-group',
        StringParameter.valueForStringParameter(this, Statics._ssmFilesystemSecurityGroupId)),
    });
  }

  private importDatabase() {
    return DatabaseInstance.fromDatabaseInstanceAttributes(this, 'database', {
      instanceEndpointAddress: StringParameter.valueForStringParameter(this, Statics._ssmDatabaseHostname),
      instanceIdentifier: '', // Not used: the provider and the services only need the endpoint, port and security group.
      port: Token.asNumber(StringParameter.valueForStringParameter(this, Statics._ssmDatabasePort)),
      securityGroups: [SecurityGroup.fromSecurityGroupId(this, 'database-security-group',
        StringParameter.valueForStringParameter(this, Statics._ssmDatabaseSecurityGroup))],
    });
  }
}

