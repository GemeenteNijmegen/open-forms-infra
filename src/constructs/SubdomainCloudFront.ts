import { Tags, Validations } from 'aws-cdk-lib';
import { ICertificate } from 'aws-cdk-lib/aws-certificatemanager';
import { AllowedMethods, CachePolicy, Distribution, OriginProtocolPolicy, OriginRequestPolicy, PriceClass, ViewerProtocolPolicy } from 'aws-cdk-lib/aws-cloudfront';
import { VpcOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';
import { AaaaRecord, ARecord, IHostedZone, RecordTarget } from 'aws-cdk-lib/aws-route53';
import { CloudFrontTarget } from 'aws-cdk-lib/aws-route53-targets';
import { Construct } from 'constructs';
import { ServiceLoadBalancer } from './LoadBalancer';

export interface SubdomainCloudFrontProps {
  /**
   * Public host name of the service, for example stable.<hosted zone>. The load balancer routes on this host.
   */
  readonly hostName: string;
  readonly publicHostedZone: IHostedZone;
  readonly loadBalancer: ServiceLoadBalancer;
  /**
   * Certificate in us-east-1 that covers the host name.
   */
  readonly certificate: ICertificate;
  readonly comment: string;
}

/**
 * Public entry for one service: a CloudFront distribution with a VPC origin to the internal load balancer, and DNS records in the public zone.
 */
export class SubdomainCloudFront extends Construct {
  constructor(scope: Construct, id: string, props: SubdomainCloudFrontProps) {
    super(scope, id);
    Tags.of(this).add('Component', 'cloudfront');

    // The origin uses the load balancer's own name, which its certificate covers; the visitor's Host header selects the listener rule.
    const origin = VpcOrigin.withApplicationLoadBalancer(props.loadBalancer.alb, {
      domainName: props.loadBalancer.loadBalancerDomainName,
      protocolPolicy: OriginProtocolPolicy.HTTPS_ONLY,
    });
    const distribution = new Distribution(this, 'distribution', {
      comment: props.comment,
      defaultBehavior: {
        origin,
        viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: AllowedMethods.ALLOW_ALL,
        originRequestPolicy: OriginRequestPolicy.ALL_VIEWER,
        cachePolicy: CachePolicy.CACHING_DISABLED,
      },
      certificate: props.certificate,
      domainNames: [props.hostName],
      priceClass: PriceClass.PRICE_CLASS_100,
    });
    Validations.of(distribution).acknowledge({
      id: 'CloudFormation-Validate::E3013',
      reason: 'The alias contains the hosted zone name from SSM, which is only known at deploy time',
    });
    props.loadBalancer.allowCloudFront(distribution);

    const target = RecordTarget.fromAlias(new CloudFrontTarget(distribution));
    new ARecord(this, 'a-record', { zone: props.publicHostedZone, recordName: props.hostName, target });
    new AaaaRecord(this, 'aaaa-record', { zone: props.publicHostedZone, recordName: props.hostName, target });
  }
}
