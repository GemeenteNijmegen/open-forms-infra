import { CustomResource, Tags } from 'aws-cdk-lib';
import { ISecurityGroup, IVpc, SecurityGroup } from 'aws-cdk-lib/aws-ec2';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { ApplicationLogLevel } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { Provider } from 'aws-cdk-lib/custom-resources';
import { Construct, IDependable } from 'constructs';
import { SecurityGroupByNameFunction } from './securityGroupByName-function';

export interface SecurityGroupByNameProps {
  /**
   * Name of a security group that is created outside this stack, for example by AWS itself.
   */
  readonly securityGroupName: string;
  readonly vpc: IVpc;
}

/**
 * Security group created outside this stack, found by name during deployment. See README.md.
 */
export class SecurityGroupByName extends Construct {
  readonly securityGroup: ISecurityGroup;
  private readonly lookup: CustomResource;

  constructor(scope: Construct, id: string, props: SecurityGroupByNameProps) {
    super(scope, id);
    Tags.of(this).add('Component', 'cloudformation-custom-resource');

    // One log group for the handler and the framework Lambda, so one place shows the event and what the handler did.
    const logGroup = new LogGroup(this, 'logs', { retention: RetentionDays.ONE_MONTH });
    const handler = new SecurityGroupByNameFunction(this, 'handler', {
      description: `CloudFormation custom resource: finds security group ${props.securityGroupName} during deployment`,
      logGroup,
      environment: {
        POWERTOOLS_LOG_LEVEL: 'INFO',
      },
    });
    // Describe actions do not support resource-level permissions.
    handler.addToRolePolicy(new PolicyStatement({
      actions: ['ec2:DescribeSecurityGroups'],
      resources: ['*'],
    }));

    const provider = new Provider(this, 'provider', {
      onEventHandler: handler,
      logGroup,
      frameworkLambdaLoggingLevel: ApplicationLogLevel.INFO,
    });
    this.lookup = new CustomResource(this, 'resource', {
      serviceToken: provider.serviceToken,
      resourceType: 'Custom::SecurityGroupByName',
      properties: {
        GroupName: props.securityGroupName,
        VpcId: props.vpc.vpcId,
      },
    });
    this.securityGroup = SecurityGroup.fromSecurityGroupId(this, 'security-group', this.lookup.getAttString('GroupId'));
  }

  /**
   * Looks the group up only after the given resource exists, for example the resource that makes AWS create the group.
   */
  lookUpAfter(resource: IDependable) {
    this.lookup.node.addDependency(resource);
  }
}
