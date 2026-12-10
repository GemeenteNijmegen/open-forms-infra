import { Duration, RemovalPolicy, Stack, Tags } from 'aws-cdk-lib';
import { AttributeType, BillingMode, Table } from 'aws-cdk-lib/aws-dynamodb';
import { ICluster } from 'aws-cdk-lib/aws-ecs';
import { Rule, Schedule } from 'aws-cdk-lib/aws-events';
import { LambdaFunction } from 'aws-cdk-lib/aws-events-targets';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';
import { OperatingHoursEnforcerFunction } from './operatingHoursEnforcer-function';

export interface OperatingHours {
  /**
   * Start hour on 24-hour clock (Europe/Amsterdam). E.g. 8 for 8 AM.
   */
  startHour: number;
  /**
   * End hour on 24-hour clock (Europe/Amsterdam). E.g. 19 for 7 PM.
   */
  endHour: number;
  /**
   * Treat Saturday and Sunday (Europe/Amsterdam) as outside operating hours.
   * @default false
   */
  weekdaysOnly?: boolean;
}

export interface OperatingHourEnforcerProps {
  operatingHours: OperatingHours;
  /**
   * The ECS cluster whose services should be scaled down outside operating hours.
   */
  cluster: ICluster;
}

/**
 * Scales all ECS services in a cluster to zero outside operating hours and restores their desired counts when operating hours resume.
 * Desired counts are kept in DynamoDB between runs. The Lambda runs at 5 minutes past each hour. See README.md.
 */
export class OperatingHourEnforcer extends Construct {
  constructor(scope: Construct, id: string, props: OperatingHourEnforcerProps) {
    super(scope, id);
    Tags.of(this).add('Component', 'operating-hours');

    const table = new Table(this, 'DesiredCountTable', {
      partitionKey: { name: 'clusterArn', type: AttributeType.STRING },
      sortKey: { name: 'serviceArn', type: AttributeType.STRING },
      removalPolicy: RemovalPolicy.DESTROY,
      billingMode: BillingMode.PAY_PER_REQUEST,
    });

    const enforcer = new OperatingHoursEnforcerFunction(this, 'Function', {
      description: 'Stops the ECS services of the cluster outside operating hours and starts them again',
      timeout: Duration.minutes(5),
      logGroup: new LogGroup(this, 'logs', { retention: RetentionDays.ONE_MONTH }),
      environment: {
        CLUSTER_ARN: props.cluster.clusterArn,
        TABLE_NAME: table.tableName,
        START_HOUR: props.operatingHours.startHour.toString(),
        END_HOUR: props.operatingHours.endHour.toString(),
        WEEKDAYS_ONLY: String(props.operatingHours.weekdaysOnly ?? false),
        POWERTOOLS_LOG_LEVEL: 'INFO',
      },
    });

    table.grantReadWriteData(enforcer);
    const stack = Stack.of(this);
    enforcer.addToRolePolicy(new PolicyStatement({ actions: ['ecs:ListServices'], resources: [props.cluster.clusterArn] }));
    enforcer.addToRolePolicy(new PolicyStatement({
      actions: ['ecs:DescribeServices', 'ecs:UpdateService'],
      resources: [`arn:aws:ecs:${stack.region}:${stack.account}:service/${props.cluster.clusterName}/*`],
      conditions: { ArnEquals: { 'ecs:cluster': props.cluster.clusterArn } },
    }));

    new Rule(this, 'Schedule', { schedule: Schedule.cron({ minute: '5' }), targets: [new LambdaFunction(enforcer)] });
  }
}
