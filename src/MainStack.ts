import { GemeenteNijmegenVpc } from '@gemeentenijmegen/aws-constructs';
import { Stack, StackProps, Token } from 'aws-cdk-lib';
import { SecurityGroup } from 'aws-cdk-lib/aws-ec2';
import { DatabaseInstance } from 'aws-cdk-lib/aws-rds';
import { HostedZone } from 'aws-cdk-lib/aws-route53';
import { Secret } from 'aws-cdk-lib/aws-secretsmanager';
import { StringParameter } from 'aws-cdk-lib/aws-ssm';
import { Construct } from 'constructs';
import { Configurable } from './configuration/ConfigurationInterfaces';
import { ContainerPlatform } from './constructs/ContainerPlatform';
import { DatabaseProvider } from './custom-resources/additional-database/DatabaseProvider';
import { OpenFormsService } from './services/OpenFormsService';
import { ListenerPriority } from './shared/ListenerPriority';
import { RedisDatabase } from './shared/RedisDatabase';
import { ServiceId } from './shared/ServiceId';
import { Statics } from './Statics';

export interface MainStackProps extends StackProps, Configurable { }

/**
 * Container platform shared by the Open Forms services, and the services themselves.
 * Requires the database stack: the database is imported through SSM.
 */
export class MainStack extends Stack {
  constructor(scope: Construct, id: string, props: MainStackProps) {
    super(scope, id, props);

    const publicHostedZone = HostedZone.fromHostedZoneAttributes(this, 'hostedzone', {
      hostedZoneId: StringParameter.valueForStringParameter(this, Statics.ssmAccountHostedZoneId),
      zoneName: StringParameter.valueForStringParameter(this, Statics.ssmAccountHostedZoneName),
    });

    const vpc = new GemeenteNijmegenVpc(this, 'vpc').vpc;
    new ContainerPlatform(this, 'containers', {
      vpc,
      publicHostedZone,
    });

    const database = DatabaseInstance.fromDatabaseInstanceAttributes(this, 'database', {
      instanceEndpointAddress: StringParameter.valueForStringParameter(this, Statics._ssmDatabaseHostname),
      instanceIdentifier: '', // Not used by DatabaseProvider.
      port: Token.asNumber(StringParameter.valueForStringParameter(this, Statics._ssmDatabasePort)),
      securityGroups: [SecurityGroup.fromSecurityGroupId(this, 'database-security-group',
        StringParameter.valueForStringParameter(this, Statics._ssmDatabaseSecurityGroup))],
    });
    const databaseAdminCredentials = Secret.fromSecretNameV2(this, 'database-admin-credentials', Statics._ssmDatabaseCredentials);

    const databaseProvider = new DatabaseProvider(this, 'database-provider', {
      instance: database,
      adminCredentialsSecret: databaseAdminCredentials,
      vpc,
    });

    const serviceConfigurations = props.configuration.openFormsServices ?? [];
    ServiceId.assertValidList(serviceConfigurations.map(service => service.id));
    ListenerPriority.assertValidList(serviceConfigurations);
    RedisDatabase.assertValidList(serviceConfigurations);
    // Own scope for the services: a service id can never clash with the other constructs of this stack.
    const services = new Construct(this, 'services');
    for (const serviceConfiguration of serviceConfigurations) {
      new OpenFormsService(services, serviceConfiguration.id, { serviceConfiguration, databaseProvider });
    }
  }
}

