import { IVpc, SecurityGroup } from 'aws-cdk-lib/aws-ec2';
import { CfnCacheCluster, CfnSubnetGroup } from 'aws-cdk-lib/aws-elasticache';
import { Construct } from 'constructs';

export interface RedisInstanceProps {
  vpc: IVpc;
}

/**
 * Single node Redis shared by all Open Forms services. Each service uses its own logical databases (16 available).
 */
export class RedisInstance extends Construct {

  readonly db: CfnCacheCluster;
  readonly securityGroup: SecurityGroup;

  constructor(scope: Construct, id: string, props: RedisInstanceProps) {
    super(scope, id);

    this.securityGroup = new SecurityGroup(this, 'redis-security-group', {
      vpc: props.vpc,
      description: 'Shared Redis of the Open Forms services',
      allowAllOutbound: true,
    });

    const redisSubnetGroup = new CfnSubnetGroup(this, 'redis-subnet-group', {
      subnetIds: props.vpc.isolatedSubnets.map((subnet) => subnet.subnetId),
      description: 'Subnet group for redis',
    });

    this.db = new CfnCacheCluster(this, 'redis-cluster', {
      autoMinorVersionUpgrade: true,
      cacheNodeType: 'cache.t4g.micro',
      engine: 'redis',
      numCacheNodes: 1,
      cacheSubnetGroupName: redisSubnetGroup.ref,
      vpcSecurityGroupIds: [this.securityGroup.securityGroupId],
      snapshotRetentionLimit: 5,
    });
  }
}
