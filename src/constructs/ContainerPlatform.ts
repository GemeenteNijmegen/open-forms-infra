import { IVpc } from 'aws-cdk-lib/aws-ec2';
import { Cluster } from 'aws-cdk-lib/aws-ecs';
import { IHostedZone } from 'aws-cdk-lib/aws-route53';
import { Construct } from 'constructs';
import { ServiceLoadBalancer } from './LoadBalancer';
import { RedisInstance } from './Redis';

export interface ContainerPlatformProps {
  vpc: IVpc;
  /**
   * Public account hosted zone from dns-management.
   */
  publicHostedZone: IHostedZone;
}

/**
 * Shared Fargate cluster, internal load balancer and Redis for the Open Forms instances.
 */
export class ContainerPlatform extends Construct {

  readonly cluster: Cluster;
  readonly loadBalancer: ServiceLoadBalancer;
  readonly redisInstance: RedisInstance;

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
  }
}
