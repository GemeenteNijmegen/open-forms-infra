import { RemoteParameters } from '@gemeentenijmegen/cross-region-parameters';
import { Stack, StackProps } from 'aws-cdk-lib';
import { Certificate, CertificateValidation } from 'aws-cdk-lib/aws-certificatemanager';
import { HostedZone } from 'aws-cdk-lib/aws-route53';
import { StringParameter } from 'aws-cdk-lib/aws-ssm';
import { Construct } from 'constructs';
import { Statics } from './Statics';

export interface CloudFrontCertificateStackProps extends StackProps {
  /**
   * Region of the SSM parameters with the account hosted zone, managed by dns-management.
   */
  hostedZoneRegion: string;
}

/**
 * Wildcard certificate for the account hosted zone, for use by CloudFront. Must be deployed in us-east-1.
 * The certificate ARN is stored in SSM in the same region.
 */
export class CloudFrontCertificateStack extends Stack {
  constructor(scope: Construct, id: string, props: CloudFrontCertificateStackProps) {
    super(scope, id, props);

    // Without alwaysUpdate the parameters are only read on create, so the stack does not change on every deploy.
    const hostedZoneParameters = new RemoteParameters(this, 'hosted-zone-parameters', {
      path: Statics.ssmAccountHostedZonePath,
      region: props.hostedZoneRegion,
      alwaysUpdate: false,
    });
    const hostedZone = HostedZone.fromHostedZoneAttributes(this, 'hosted-zone', {
      hostedZoneId: hostedZoneParameters.get(Statics.ssmAccountHostedZoneId),
      zoneName: hostedZoneParameters.get(Statics.ssmAccountHostedZoneName),
    });

    const certificate = new Certificate(this, 'wildcard-certificate', {
      domainName: `*.${hostedZone.zoneName}`,
      subjectAlternativeNames: [hostedZone.zoneName],
      validation: CertificateValidation.fromDns(),
    });

    new StringParameter(this, 'certificate-arn', {
      stringValue: certificate.certificateArn,
      parameterName: Statics.ssmWildcardCertificateArn,
      description: 'ARN of the wildcard certificate for CloudFront',
    });
  }
}
