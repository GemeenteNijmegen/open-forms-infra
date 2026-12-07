import { Duration, Tags, Token } from 'aws-cdk-lib';
import { Port, SecurityGroup } from 'aws-cdk-lib/aws-ec2';
import { AwsLogDriver, ContainerDefinition, ContainerImage, CpuArchitecture, FargateService, FargateTaskDefinition, Secret } from 'aws-cdk-lib/aws-ecs';
import { AccessPoint } from 'aws-cdk-lib/aws-efs';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { ISecret } from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';
import type { OpenFormsPlatform } from './OpenFormsService';

/**
 * What every Open Forms container of one service gets: same image, environment and secrets.
 */
export interface OpenFormsContainerSettings {
  serviceId: string;
  image: string;
  environment: Record<string, string>;
  secretKey: ISecret;
  /**
   * Secret with { username, password } of the database owner of the service.
   */
  databaseCredentials: ISecret;
}

/**
 * Folders of a service on the shared EFS file system, each through its own access point.
 */
export interface OpenFormsMedia {
  media: AccessPoint;
  privateMedia: AccessPoint;
}

export interface OpenFormsEcsServiceProps {
  platform: OpenFormsPlatform;
  settings: OpenFormsContainerSettings;
  /**
   * web, worker or beat: name of the Open Forms container and its log group, and part of OTEL_SERVICE_NAME.
   */
  component: string;
  cpu: number;
  memoryLimitMiB: number;
  /**
   * Command of the Open Forms container. Without it the image starts web.
   */
  command?: string[];
  /**
   * Health check of the Open Forms container, as a shell command. Its output goes to the container log.
   */
  healthCheck: string;
  /**
   * Time before a failing health check counts, so a first start with migrations does not get the task stopped.
   */
  healthCheckStartPeriod: Duration;
  /**
   * Mounted at /app/media and /app/private_media when given.
   */
  media?: OpenFormsMedia;
  /**
   * Time the load balancer health check is ignored after a task starts. Only for a service behind the load balancer.
   */
  healthCheckGracePeriod?: Duration;
}

/**
 * One ECS service with an Open Forms container: web, worker or beat.
 * Has access to the database, Redis and, with media, the file system. ECS Exec is on for every container.
 */
export class OpenFormsEcsService extends Construct {
  /**
   * Secrets every Open Forms container needs to start.
   */
  static secrets(settings: OpenFormsContainerSettings): Record<string, Secret> {
    return {
      SECRET_KEY: Secret.fromSecretsManager(settings.secretKey),
      DB_USER: Secret.fromSecretsManager(settings.databaseCredentials, 'username'),
      DB_PASSWORD: Secret.fromSecretsManager(settings.databaseCredentials, 'password'),
    };
  }

  readonly service: FargateService;
  readonly taskDefinition: FargateTaskDefinition;
  readonly openFormsContainer: ContainerDefinition;
  private readonly volumeNames = new Set<string>();

  constructor(scope: Construct, id: string, props: OpenFormsEcsServiceProps) {
    super(scope, id);
    const { platform, settings, component } = props;
    Tags.of(this).add('Component', component);

    this.taskDefinition = new FargateTaskDefinition(this, 'task', {
      cpu: props.cpu,
      memoryLimitMiB: props.memoryLimitMiB,
      // The Open Forms image is only published for amd64.
      runtimePlatform: { cpuArchitecture: CpuArchitecture.X86_64 },
    });

    this.openFormsContainer = this.taskDefinition.addContainer(component, {
      image: ContainerImage.fromRegistry(settings.image),
      command: props.command,
      environment: {
        ...settings.environment,
        OTEL_SERVICE_NAME: `open-forms-${settings.serviceId}-${component}`,
      },
      secrets: OpenFormsEcsService.secrets(settings),
      logging: this.logDriver(component),
      healthCheck: {
        command: ['CMD-SHELL', `${props.healthCheck} >> /proc/1/fd/1 2>&1`],
        interval: Duration.seconds(30),
        timeout: Duration.seconds(10),
        retries: 3,
        startPeriod: props.healthCheckStartPeriod,
      },
    });

    if (props.media) {
      this.mount(props.media.media, 'media', '/app/media', false, this.openFormsContainer);
      this.mount(props.media.privateMedia, 'private-media', '/app/private_media', false, this.openFormsContainer);
    }

    const securityGroup = new SecurityGroup(this, 'security-group', {
      vpc: platform.vpc,
      description: `${settings.serviceId}: Open Forms ${component}`,
    });
    this.service = new FargateService(this, 'service', {
      cluster: platform.cluster,
      taskDefinition: this.taskDefinition,
      securityGroups: [securityGroup],
      desiredCount: 1,
      circuitBreaker: { rollback: true },
      enableExecuteCommand: true,
      healthCheckGracePeriod: props.healthCheckGracePeriod,
      // The new task starts first and the old one stops once the new one is healthy, so there is no gap.
      minHealthyPercent: 100,
      maxHealthyPercent: 200,
    });

    platform.database.connections.allowDefaultPortFrom(this.service, `${settings.serviceId}: Open Forms ${component}`);
    platform.redis.securityGroup.connections.allowFrom(this.service,
      Port.tcp(Token.asNumber(platform.redis.db.attrRedisEndpointPort)), `${settings.serviceId}: Open Forms ${component}`);
    if (props.media) {
      platform.fileSystem.connections.allowDefaultPortFrom(this.service, `${settings.serviceId}: Open Forms ${component}`);
      platform.fileSystem.grantReadWrite(this.taskDefinition.taskRole);
    }
  }

  /**
   * Log driver to a log group of its own for this container, kept for a month.
   */
  logDriver(name: string) {
    const logGroup = new LogGroup(this, `${name}-logs`, { retention: RetentionDays.ONE_MONTH });
    Tags.of(logGroup).add('Component', name);
    return new AwsLogDriver({ logGroup, streamPrefix: name });
  }

  /**
   * Mounts a folder on the shared file system through its access point. The task does not start without the grant on the file system.
   */
  mount(accessPoint: AccessPoint, volumeName: string, containerPath: string, readOnly: boolean, container: ContainerDefinition) {
    if (!this.volumeNames.has(volumeName)) {
      this.volumeNames.add(volumeName);
      this.taskDefinition.addVolume({
        name: volumeName,
        efsVolumeConfiguration: {
          fileSystemId: accessPoint.fileSystem.fileSystemId,
          transitEncryption: 'ENABLED',
          authorizationConfig: { accessPointId: accessPoint.accessPointId, iam: 'ENABLED' },
        },
      });
    }
    container.addMountPoints({ sourceVolume: volumeName, containerPath, readOnly });
  }
}
