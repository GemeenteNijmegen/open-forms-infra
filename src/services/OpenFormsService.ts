import { Duration, RemovalPolicy, Tags } from 'aws-cdk-lib';
import { ICertificate } from 'aws-cdk-lib/aws-certificatemanager';
import { IVpc } from 'aws-cdk-lib/aws-ec2';
import { Cluster } from 'aws-cdk-lib/aws-ecs';
import { AccessPoint, IFileSystem } from 'aws-cdk-lib/aws-efs';
import { IDatabaseInstance } from 'aws-cdk-lib/aws-rds';
import { IHostedZone } from 'aws-cdk-lib/aws-route53';
import { Secret } from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';
import { OpenFormsContainerSettings, OpenFormsEcsService, OpenFormsMedia } from './OpenFormsEcsService';
import { OpenFormsWeb } from './OpenFormsWeb';
import { OpenFormsServiceConfiguration } from '../configuration/ConfigurationInterfaces';
import { ServiceLoadBalancer } from '../constructs/LoadBalancer';
import { RedisInstance } from '../constructs/Redis';
import { SubdomainCloudFront } from '../constructs/SubdomainCloudFront';
import { AdditionalDatabase } from '../custom-resources/additional-database/AdditionalDatabase';
import { DatabaseProvider } from '../custom-resources/additional-database/DatabaseProvider';
import { ServiceId } from '../shared/ServiceId';
import { Statics } from '../Statics';

/**
 * Everything the Open Forms services share. Created once in MainStack and passed to every service.
 */
export interface OpenFormsPlatform {
  vpc: IVpc;
  /**
   * Public account hosted zone from dns-management.
   */
  publicHostedZone: IHostedZone;
  cluster: Cluster;
  loadBalancer: ServiceLoadBalancer;
  /**
   * Wildcard certificate in us-east-1 for the CloudFront distributions.
   */
  wildcardCertificate: ICertificate;
  redis: RedisInstance;
  database: IDatabaseInstance;
  databaseProvider: DatabaseProvider;
  fileSystem: IFileSystem;
}

export interface OpenFormsServiceProps {
  serviceConfiguration: OpenFormsServiceConfiguration;
  platform: OpenFormsPlatform;
}

/**
 * One Open Forms service on the shared platform: its own database and folders on the file system,
 * web with nginx behind the load balancer, worker and beat, and CloudFront with DNS records for public access.
 */
export class OpenFormsService extends Construct {
  readonly databaseName: string;
  readonly databaseCredentials: Secret;

  constructor(scope: Construct, id: string, props: OpenFormsServiceProps) {
    super(scope, id);
    // Selects all resources of one service in the console, for example its log groups.
    Tags.of(this).add('OpenFormsService', props.serviceConfiguration.id);

    this.databaseName = ServiceId.toDatabaseName(props.serviceConfiguration.id);

    this.databaseCredentials = new Secret(this, 'database-credentials', {
      secretName: Statics.databaseCredentialsName(this.databaseName),
      description: `${props.serviceConfiguration.id}: database owner of the Open Forms service`,
      generateSecretString: {
        excludePunctuation: true,
        secretStringTemplate: JSON.stringify({ username: this.databaseName }),
        generateStringKey: 'password',
      },
    });

    // Disposable service: the database and its owner are dropped when the service is removed, unless dropDatabaseOnRemoval is false.
    const dropDatabase = props.serviceConfiguration.disposable && (props.serviceConfiguration.disposable.dropDatabaseOnRemoval ?? true);
    const database = new AdditionalDatabase(this, 'database', {
      provider: props.platform.databaseProvider,
      dbUserCredentialsSecret: this.databaseCredentials,
      databaseName: this.databaseName,
      removalPolicy: dropDatabase ? RemovalPolicy.DESTROY : RemovalPolicy.RETAIN,
    });

    const configuration = props.serviceConfiguration;
    const hostName = `${configuration.id}.${props.platform.publicHostedZone.zoneName}`;
    const settings: OpenFormsContainerSettings = {
      serviceId: configuration.id,
      image: configuration.image,
      environment: this.environment(props, hostName),
      secretKey: Secret.fromSecretNameV2(this, 'secret-key', Statics._ssmOpenFormsSecretKey),
      databaseCredentials: this.databaseCredentials,
    };
    const media = this.createMedia(props);

    const web = new OpenFormsWeb(this, 'web', {
      platform: props.platform,
      settings,
      media,
      hostName,
      listenerPriority: configuration.listenerPriority,
      superuserCredentials: (configuration.createSuperuser ?? true)
        ? Secret.fromSecretNameV2(this, 'superuser-credentials', Statics._ssmOpenFormsSuperuserCredentials)
        : undefined,
    });

    new SubdomainCloudFront(this, 'cloudfront', {
      hostName,
      publicHostedZone: props.platform.publicHostedZone,
      loadBalancer: props.platform.loadBalancer,
      certificate: props.platform.wildcardCertificate,
      comment: `${configuration.id}: Open Forms service`,
    });

    const worker = new OpenFormsEcsService(this, 'worker', {
      platform: props.platform,
      settings,
      component: 'worker',
      cpu: 512,
      memoryLimitMiB: 1024,
      command: ['/celery_worker.sh'],
      // The worker calls itself celery@<host name up to the first dot>; on Fargate the host name has dots, so pass the same name.
      healthCheck: 'maykin-common worker-health-check --broker "$CELERY_BROKER_URL" --liveness-file /app/tmp/celery_worker_event_loop.live'
        + ' --max-age=70 --worker-name="celery@${HOSTNAME%%.*}" >> /proc/1/fd/1 2>&1',
      healthCheckStartPeriod: Duration.seconds(120),
      media,
    });

    const beat = new OpenFormsEcsService(this, 'beat', {
      platform: props.platform,
      settings,
      component: 'beat',
      cpu: 256,
      memoryLimitMiB: 512,
      command: ['/celery_beat.sh'],
      healthCheck: 'maykin-common beat-health-check --file=/app/tmp/celery_beat.live --max-age=120 >> /proc/1/fd/1 2>&1',
      healthCheckStartPeriod: Duration.seconds(120),
    });

    // Every component needs the database and its user, and web runs migrate on its first start, so start only once they exist.
    for (const ecsService of [web.ecsService.service, worker.service, beat.service]) {
      ecsService.node.addDependency(database);
    }
  }

  /**
   * The environment from the configuration, with the values from the infrastructure on top.
   */
  private environment(props: OpenFormsServiceProps, hostName: string): Record<string, string> {
    const { platform, serviceConfiguration } = props;
    const redis = `${platform.redis.db.attrRedisEndpointAddress}:${platform.redis.db.attrRedisEndpointPort}`;
    const { cache, celery } = serviceConfiguration.redisDatabases;
    return {
      ENVIRONMENT_LABEL: serviceConfiguration.id,
      ...serviceConfiguration.environment,
      // Strict on purpose: Open Forms only starts a form from a URL whose host is in this list, and * does not count.
      // localhost is for the health check inside the container.
      ALLOWED_HOSTS: `${hostName},localhost`,
      BASE_URL: `https://${hostName}`,
      CSRF_TRUSTED_ORIGINS: `https://${hostName}`,
      IS_HTTPS: 'True',
      // CloudFront, the load balancer and nginx: Open Forms takes the visitor's address for login blocking and throttling from X-Forwarded-For.
      NUM_PROXIES: '3',
      DB_HOST: platform.database.dbInstanceEndpointAddress,
      DB_PORT: platform.database.dbInstanceEndpointPort,
      DB_NAME: this.databaseName,
      CACHE_DEFAULT: `${redis}/${cache}`,
      CACHE_AXES: `${redis}/${cache}`,
      CACHE_PORTALOCKER: `${redis}/${cache}`,
      CELERY_BROKER_URL: `redis://${redis}/${celery}`,
      CELERY_RESULT_BACKEND: `redis://${redis}/${celery}`,
    };
  }

  /**
   * Own folders on the shared file system, owned by the user Open Forms runs as (1000). Removing the service keeps the files.
   */
  private createMedia(props: OpenFormsServiceProps): OpenFormsMedia {
    const accessPoint = (name: string) => new AccessPoint(this, `${name}-access-point`, {
      fileSystem: props.platform.fileSystem,
      path: `/open-forms/${props.serviceConfiguration.id}/${name}`,
      createAcl: { ownerUid: '1000', ownerGid: '1000', permissions: '755' },
      posixUser: { uid: '1000', gid: '1000' },
    });
    return { media: accessPoint('media'), privateMedia: accessPoint('private-media') };
  }
}
