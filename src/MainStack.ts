import { GemeenteNijmegenVpc } from '@gemeentenijmegen/aws-constructs';
import { Stack, StackProps } from 'aws-cdk-lib';
import { HostedZone } from 'aws-cdk-lib/aws-route53';
import { StringParameter } from 'aws-cdk-lib/aws-ssm';
import { Construct } from 'constructs';
import { Configurable } from './configuration/ConfigurationInterfaces';
import { ContainerPlatform } from './constructs/ContainerPlatform';
import { Statics } from './Statics';

export interface MainStackProps extends StackProps, Configurable { }

/**
 * Container platform shared by the Open Forms instances.
 */
export class MainStack extends Stack {
  constructor(scope: Construct, id: string, props: MainStackProps) {
    super(scope, id, props);

    const publicHostedZone = HostedZone.fromHostedZoneAttributes(this, 'hostedzone', {
      hostedZoneId: StringParameter.valueForStringParameter(this, Statics.ssmAccountHostedZoneId),
      zoneName: StringParameter.valueForStringParameter(this, Statics.ssmAccountHostedZoneName),
    });

    new ContainerPlatform(this, 'containers', {
      vpc: new GemeenteNijmegenVpc(this, 'vpc').vpc,
      publicHostedZone,
    });
  }
}
