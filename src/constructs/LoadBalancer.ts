import { Duration, Tags } from 'aws-cdk-lib';
import { Certificate, CertificateValidation } from 'aws-cdk-lib/aws-certificatemanager';
import { IDistribution } from 'aws-cdk-lib/aws-cloudfront';
import { IVpc, Port, SecurityGroup, SubnetType } from 'aws-cdk-lib/aws-ec2';
import { ApplicationListener, ApplicationLoadBalancer, ApplicationProtocol, ListenerAction, SslPolicy } from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import { ARecord, IHostedZone, PrivateHostedZone, RecordTarget } from 'aws-cdk-lib/aws-route53';
import { LoadBalancerTarget } from 'aws-cdk-lib/aws-route53-targets';
import { Bucket } from 'aws-cdk-lib/aws-s3';
import { Construct } from 'constructs';
import { SecurityGroupByName } from '../custom-resources/security-group-by-name/SecurityGroupByName';

export interface ServiceLoadBalancerProps {
  vpc: IVpc;
  /**
   * Public account hosted zone from dns-management. Used for the name alb.<zone> and to validate the certificate.
   * The record of the load balancer itself is in a private zone.
   */
  publicHostedZone: IHostedZone;
}

/**
 * Internal load balancer for all services, reachable inside the VPC as alb.<hosted zone>.
 * Requests without a matching listener rule get a 404.
 */
export class ServiceLoadBalancer extends Construct {

  readonly alb: ApplicationLoadBalancer;
  readonly listener: ApplicationListener;
  /**
   * Own name of the load balancer, alb.<hosted zone>: name of the private zone and of the certificate, not the public hosted zone.
   * A CloudFront VPC origin must use this name, otherwise the certificate does not match.
   */
  readonly loadBalancerDomainName: string;
  private readonly vpc: IVpc;
  private cloudFrontSecurityGroup?: SecurityGroupByName;

  constructor(scope: Construct, id: string, props: ServiceLoadBalancerProps) {
    super(scope, id);
    this.vpc = props.vpc;

    this.loadBalancerDomainName = `alb.${props.publicHostedZone.zoneName}`;
    const certificate = new Certificate(this, 'cert', {
      domainName: this.loadBalancerDomainName,
      validation: CertificateValidation.fromDns(props.publicHostedZone),
    });

    // Own security group for a readable description in the console; like the default one, outbound only to registered targets.
    const securityGroup = new SecurityGroup(this, 'alb-security-group', {
      vpc: props.vpc,
      description: 'Internal load balancer of the Open Forms services',
      allowAllOutbound: false,
    });
    this.alb = new ApplicationLoadBalancer(this, 'alb', {
      vpc: props.vpc,
      vpcSubnets: { subnetType: SubnetType.PRIVATE_WITH_EGRESS },
      securityGroup,
    });

    /**
     * Private zone for only alb.<hosted zone>: the internal name of the load balancer only resolves inside the VPC.
     * The certificate is still validated in the public zone.
     * Never give this zone the name of the public zone or of a parent domain: inside the VPC that hides all other records of the public zone.
     */
    const privateHostedZone = new PrivateHostedZone(this, 'private-hostedzone', {
      vpc: props.vpc,
      zoneName: this.loadBalancerDomainName,
      comment: 'Internal DNS name of the load balancer',
    });
    new ARecord(this, 'a-record', {
      target: RecordTarget.fromAlias(new LoadBalancerTarget(this.alb)),
      zone: privateHostedZone,
    });

    this.listener = this.alb.addListener('listener', {
      port: 443,
      certificates: [certificate],
      // Explicit TLS 1.2 and 1.3 policy instead of the older default policy of the listener.
      sslPolicy: SslPolicy.RECOMMENDED_TLS,
      open: false,
      defaultAction: ListenerAction.fixedResponse(404, {
        contentType: 'text/plain',
        messageBody: 'Niet gevonden',
      }),
    });

    this.alb.addListener('http-listener', {
      protocol: ApplicationProtocol.HTTP,
      open: false,
      defaultAction: ListenerAction.redirect({ permanent: true, protocol: 'HTTPS' }),
    });

    // Access logs are kept for 30 days.
    const accessLogs = new Bucket(this, 'access-logs', {
      lifecycleRules: [{ expiration: Duration.days(30) }],
    });
    // S3 has no description field; a tag makes the bucket recognisable without a fixed bucket name.
    Tags.of(accessLogs).add('Description', 'Access logs of the internal load balancer');
    this.alb.logAccessLogs(accessLogs);
  }

  /**
   * Allows HTTPS from the CloudFront VPC origins to the load balancer. Call once for every distribution with a VPC origin to this load balancer.
   * AWS creates the security group of the VPC origins together with the first VPC origin, so it is looked up after all distributions.
   */
  allowCloudFront(distribution: IDistribution) {
    if (!this.cloudFrontSecurityGroup) {
      this.cloudFrontSecurityGroup = new SecurityGroupByName(this, 'cfn-cloudfront-sg', {
        securityGroupName: 'CloudFront-VPCOrigins-Service-SG',
        vpc: this.vpc,
      });
      this.alb.connections.allowFrom(this.cloudFrontSecurityGroup.securityGroup, Port.HTTPS, 'CloudFront VPC origins');
    }
    this.cloudFrontSecurityGroup.lookUpAfter(distribution);
  }
}
