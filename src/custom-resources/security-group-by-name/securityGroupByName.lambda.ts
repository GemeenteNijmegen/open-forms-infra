import { Logger } from '@aws-lambda-powertools/logger';
import { DescribeSecurityGroupsCommand, EC2Client } from '@aws-sdk/client-ec2';
import { CdkCustomResourceEvent, CdkCustomResourceResponse, Context } from 'aws-lambda';

/**
 * Finds the ID of a security group by name and VPC, and returns it as attribute GroupId. See README.md.
 *
 * Resource properties: GroupName, VpcId.
 * Errors are thrown, not returned: the custom resource provider only reports a failure to CloudFormation when the handler throws.
 */

const logger = new Logger({ serviceName: 'security-group-by-name' });
const ec2 = new EC2Client();

export async function handler(event: CdkCustomResourceEvent, context: Context): Promise<CdkCustomResourceResponse> {
  logger.addContext(context);
  const groupName = event.ResourceProperties.GroupName;
  const vpcId = event.ResourceProperties.VpcId;
  logger.appendKeys({ requestType: event.RequestType, groupName, vpcId });
  try {
    if (event.RequestType === 'Delete') {
      logger.info('Nothing to delete: the security group is not managed by this stack');
      return {};
    }
    const groupId = await findSecurityGroupId(groupName, vpcId);
    logger.info('Security group found', { groupId });
    return { PhysicalResourceId: groupId, Data: { GroupId: groupId } };
  } catch (error) {
    logger.error('Lookup failed', error as Error);
    throw error;
  } finally {
    logger.resetKeys();
  }
}

async function findSecurityGroupId(groupName: string, vpcId: string): Promise<string> {
  const response = await ec2.send(new DescribeSecurityGroupsCommand({
    Filters: [
      { Name: 'group-name', Values: [groupName] },
      { Name: 'vpc-id', Values: [vpcId] },
    ],
  }));
  const groupId = response.SecurityGroups?.[0]?.GroupId;
  if (!groupId) {
    throw new Error(`Security group ${groupName} not found in VPC ${vpcId}`);
  }
  return groupId;
}
