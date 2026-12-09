import { RemoteParameters } from '@gemeentenijmegen/cross-region-parameters';
import { Certificate, ICertificate } from 'aws-cdk-lib/aws-certificatemanager';
import { IVpc } from 'aws-cdk-lib/aws-ec2';
import { Cluster } from 'aws-cdk-lib/aws-ecs';
import { IHostedZone } from 'aws-cdk-lib/aws-route53';
import { Construct } from 'constructs';
import { ServiceLoadBalancer } from './LoadBalancer';
import { RedisInstance } from './Redis';
import { Statics } from '../Statics';

export interface ContainerPlatformProps {
  vpc: IVpc;
  /**
   * Public account hosted zone from dns-management.
   */
  publicHostedZone: IHostedZone;
}

/**
 * Shared Fargate cluster, internal load balancer, Redis and CloudFront certificate for the Open Forms services.
 */
export class ContainerPlatform extends Construct {

  readonly cluster: Cluster;
  readonly loadBalancer: ServiceLoadBalancer;
  readonly redisInstance: RedisInstance;
  /**
   * Wildcard certificate of the account hosted zone in us-east-1, for CloudFront.
   */
  readonly wildcardCertificate: ICertificate;

  constructor(scope: Construct, id: string, props: ContainerPlatformProps) {
    super(scope, id);

    this.cluster = new Cluster(this, 'cluster', {
      vpc: props.vpc,
    });

    this.loadBalancer = new ServiceLoadBalancer(this, 'loadbalancer', {
      vpc: props.vpc,
      publicHostedZone: props.publicHostedZone,
    });

    this.redisInstance = new RedisInstance(this, 'redis-instance', {
      vpc: props.vpc,
    });

    this.wildcardCertificate = this.importWildcardCertificate();
  }

  private importWildcardCertificate() {
    // Without alwaysUpdate the parameter is only read on create, so the stack does not change on every deploy.
    const certificateParameters = new RemoteParameters(this, 'wildcard-certificate-parameters', {
      path: Statics.ssmWildcardCertificatePath,
      region: 'us-east-1',
      alwaysUpdate: false,
    });
    return Certificate.fromCertificateArn(this, 'wildcard-certificate', certificateParameters.get(Statics.ssmWildcardCertificateArn));
  }
}
