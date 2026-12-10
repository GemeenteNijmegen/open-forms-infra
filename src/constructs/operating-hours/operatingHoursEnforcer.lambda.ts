import { Logger } from '@aws-lambda-powertools/logger';
import { DeleteItemCommand, DynamoDBClient, PutItemCommand, QueryCommand } from '@aws-sdk/client-dynamodb';
import { DescribeServicesCommand, ECSClient, ListServicesCommand, UpdateServiceCommand } from '@aws-sdk/client-ecs';

interface ServiceDesiredCount {
  serviceArn: string;
  desiredCount: number;
}

const logger = new Logger({ serviceName: 'operating-hours' });
const ecsClient = new ECSClient({});
const dynamoClient = new DynamoDBClient({});

export async function handler(): Promise<void> {
  const clusterArn = process.env.CLUSTER_ARN!;
  const tableName = process.env.TABLE_NAME!;
  const startHour = parseInt(process.env.START_HOUR!);
  const endHour = parseInt(process.env.END_HOUR!);
  const weekdaysOnly = process.env.WEEKDAYS_ONLY === 'true';

  const currentLocalHour = getLocalHour('Europe/Amsterdam');
  const weekend = isWeekend('Europe/Amsterdam');
  const within = isWithinOperatingHours(currentLocalHour, startHour, endHour) && !(weekdaysOnly && weekend);
  logger.info('Operating hours checked', { clusterArn, currentHour: currentLocalHour, startHour, endHour, weekdaysOnly, weekend, within });

  if (within) {
    await startServices(clusterArn, tableName);
  } else {
    await stopServices(clusterArn, tableName);
  }
}

export function isWithinOperatingHours(currentHour: number, startHour: number, endHour: number): boolean {
  if (startHour <= endHour) {
    return currentHour >= startHour && currentHour < endHour;
  }
  // Spans midnight
  return currentHour >= startHour || currentHour < endHour;
}

async function stopServices(clusterArn: string, tableName: string): Promise<void> {
  // Saved counts mean the services were already stopped by this function.
  const existing = await loadSavedCounts(clusterArn, tableName);
  if (existing.length > 0) {
    logger.info('Services already stopped, skipping');
    return;
  }

  const serviceArns = await listAllServices(clusterArn);
  if (serviceArns.length === 0) {
    logger.info('No services found in cluster');
    return;
  }

  for (const { serviceArn, desiredCount } of await describeServices(clusterArn, serviceArns)) {
    if (desiredCount === 0) continue;
    await saveDesiredCount(tableName, clusterArn, serviceArn, desiredCount);
    await setServiceDesiredCount(clusterArn, serviceArn, 0);
    logger.info('Service stopped', { serviceArn, savedDesiredCount: desiredCount });
  }
}

async function startServices(clusterArn: string, tableName: string): Promise<void> {
  const saved = await loadSavedCounts(clusterArn, tableName);
  if (saved.length === 0) {
    logger.info('No saved state found, services already running');
    return;
  }

  for (const { serviceArn, desiredCount } of saved) {
    await setServiceDesiredCount(clusterArn, serviceArn, desiredCount);
    await deleteSavedCount(tableName, clusterArn, serviceArn);
    logger.info('Service started', { serviceArn, desiredCount });
  }
}

async function listAllServices(clusterArn: string): Promise<string[]> {
  const serviceArns: string[] = [];
  let nextToken: string | undefined;
  do {
    const response = await ecsClient.send(new ListServicesCommand({ cluster: clusterArn, nextToken, maxResults: 100 }));
    serviceArns.push(...(response.serviceArns ?? []));
    nextToken = response.nextToken;
  } while (nextToken);
  return serviceArns;
}

async function describeServices(clusterArn: string, serviceArns: string[]): Promise<ServiceDesiredCount[]> {
  const services: ServiceDesiredCount[] = [];
  // DescribeServices accepts at most 10 per call
  for (let i = 0; i < serviceArns.length; i += 10) {
    const response = await ecsClient.send(new DescribeServicesCommand({ cluster: clusterArn, services: serviceArns.slice(i, i + 10) }));
    for (const service of response.services ?? []) {
      services.push({ serviceArn: service.serviceArn!, desiredCount: service.desiredCount ?? 0 });
    }
  }
  return services;
}

async function setServiceDesiredCount(clusterArn: string, serviceArn: string, desiredCount: number): Promise<void> {
  await ecsClient.send(new UpdateServiceCommand({ cluster: clusterArn, service: serviceArn, desiredCount }));
}

async function saveDesiredCount(tableName: string, clusterArn: string, serviceArn: string, desiredCount: number): Promise<void> {
  await dynamoClient.send(new PutItemCommand({
    TableName: tableName,
    Item: { clusterArn: { S: clusterArn }, serviceArn: { S: serviceArn }, desiredCount: { N: desiredCount.toString() } },
  }));
}

async function loadSavedCounts(clusterArn: string, tableName: string): Promise<ServiceDesiredCount[]> {
  const response = await dynamoClient.send(new QueryCommand({
    TableName: tableName,
    KeyConditionExpression: 'clusterArn = :clusterArn',
    ExpressionAttributeValues: { ':clusterArn': { S: clusterArn } },
  }));
  return (response.Items ?? []).map(item => ({ serviceArn: item.serviceArn.S!, desiredCount: parseInt(item.desiredCount.N!) }));
}

async function deleteSavedCount(tableName: string, clusterArn: string, serviceArn: string): Promise<void> {
  await dynamoClient.send(new DeleteItemCommand({ TableName: tableName, Key: { clusterArn: { S: clusterArn }, serviceArn: { S: serviceArn } } }));
}

export function getLocalHour(timezone: string): number {
  const hour = parseInt(new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour: 'numeric', hour12: false }).format(new Date()), 10);
  // 'en-US' with hour12:false returns 24 for midnight
  return hour === 24 ? 0 : hour;
}

export function isWeekend(timezone: string): boolean {
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short' }).format(new Date());
  return weekday === 'Sat' || weekday === 'Sun';
}
