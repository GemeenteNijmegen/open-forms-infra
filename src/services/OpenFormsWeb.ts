import { readFileSync } from 'fs';
import { join } from 'path';
import { Duration } from 'aws-cdk-lib';
import { ContainerDependencyCondition, ContainerImage, Secret } from 'aws-cdk-lib/aws-ecs';
import { ApplicationListenerRule, ApplicationProtocol, ApplicationTargetGroup, ListenerAction, ListenerCondition, TargetType } from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import { ISecret } from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';
import { OpenFormsContainerSettings, OpenFormsEcsService, OpenFormsMedia } from './OpenFormsEcsService';
import type { OpenFormsPlatform } from './OpenFormsService';

export interface OpenFormsWebProps {
  platform: OpenFormsPlatform;
  settings: OpenFormsContainerSettings;
  media: OpenFormsMedia;
  hostName: string;
  listenerPriority: number;
  /**
   * Secret with { username, email, password } of the first superuser. Without it no superuser is created.
   */
  superuserCredentials?: ISecret;
}

/**
 * Web of one Open Forms service: Open Forms itself, nginx in front of it and the container that creates the first superuser.
 * The load balancer sends requests for the host name to nginx.
 */
export class OpenFormsWeb extends Construct {
  static readonly NGINX_PORT = 8080;

  readonly ecsService: OpenFormsEcsService;

  constructor(scope: Construct, id: string, props: OpenFormsWebProps) {
    super(scope, id);

    this.ecsService = new OpenFormsEcsService(this, 'ecs', {
      platform: props.platform,
      settings: props.settings,
      component: 'web',
      cpu: 1024,
      memoryLimitMiB: 2048,
      /**
       * Output not to /proc/1/fd/1 as for worker and beat: uwsgi replaces its stdout with a socket for its loggers, which cannot be opened there.
       * uwsgi logs the health check requests itself.
       */
      healthCheck: 'maykin-common health-check --endpoint=http://localhost:8000/_healthz/livez/ --timeout=3',
      // The first start runs all migrations. 300 seconds is the maximum of ECS.
      healthCheckStartPeriod: Duration.seconds(300),
      // Same reason: nginx waits for web, so the load balancer only gets an answer after the migrations.
      healthCheckGracePeriod: Duration.seconds(300),
      media: props.media,
    });

    this.addNginx(props.media);
    if (props.superuserCredentials) {
      this.addCreateSuperuser(props.settings, props.superuserCredentials);
    }
    this.addToLoadBalancer(props);
  }

  /**
   * nginx sends private files after Open Forms has checked access. Its configuration is in src/containers/nginx, see the README there.
   */
  private addNginx(media: OpenFormsMedia) {
    const nginx = this.ecsService.taskDefinition.addContainer('nginx', {
      image: ContainerImage.fromRegistry('public.ecr.aws/nginx/nginx-unprivileged:1.30.8-alpine'),
      environment: {
        NGINX_CONFIGURATION: readFileSync(join(__dirname, '..', 'containers', 'nginx', 'default.conf'), 'utf8'),
      },
      command: ['sh', '-c', 'printf "%s" "$NGINX_CONFIGURATION" > /etc/nginx/conf.d/default.conf && exec nginx -g "daemon off;"'],
      portMappings: [{ containerPort: OpenFormsWeb.NGINX_PORT }],
      logging: this.ecsService.logDriver('nginx'),
      healthCheck: {
        command: ['CMD-SHELL', `curl -fsS http://localhost:${OpenFormsWeb.NGINX_PORT}/_health/ >> /proc/1/fd/1 2>&1`],
        interval: Duration.seconds(30),
        timeout: Duration.seconds(5),
        retries: 3,
      },
    });
    // Only take traffic once Open Forms answers, so the load balancer does not mark a task healthy during migrations.
    nginx.addContainerDependencies({ container: this.ecsService.openFormsContainer, condition: ContainerDependencyCondition.HEALTHY });
    this.ecsService.mount(media.privateMedia, 'private-media', '/private-media', true, nginx);
  }

  /**
   * Creates the first superuser and stops. When the user already exists it stops with an error; web keeps running.
   */
  private addCreateSuperuser(settings: OpenFormsContainerSettings, superuserCredentials: ISecret) {
    const createSuperuser = this.ecsService.taskDefinition.addContainer('create-superuser', {
      image: ContainerImage.fromRegistry(settings.image),
      command: ['python', 'src/manage.py', 'createsuperuser', '--no-input'],
      essential: false,
      environment: {
        ...settings.environment,
        OTEL_SERVICE_NAME: `open-forms-${settings.serviceId}-create-superuser`,
      },
      secrets: {
        ...OpenFormsEcsService.secrets(settings),
        DJANGO_SUPERUSER_USERNAME: Secret.fromSecretsManager(superuserCredentials, 'username'),
        DJANGO_SUPERUSER_EMAIL: Secret.fromSecretsManager(superuserCredentials, 'email'),
        DJANGO_SUPERUSER_PASSWORD: Secret.fromSecretsManager(superuserCredentials, 'password'),
      },
      logging: this.ecsService.logDriver('create-superuser'),
    });
    // After migrations, so the user table exists.
    createSuperuser.addContainerDependencies({ container: this.ecsService.openFormsContainer, condition: ContainerDependencyCondition.HEALTHY });
  }

  private addToLoadBalancer(props: OpenFormsWebProps) {
    const targetGroup = new ApplicationTargetGroup(this, 'target-group', {
      vpc: props.platform.vpc,
      targetType: TargetType.IP,
      protocol: ApplicationProtocol.HTTP,
      port: OpenFormsWeb.NGINX_PORT,
      targets: [this.ecsService.service.loadBalancerTarget({ containerName: 'nginx', containerPort: OpenFormsWeb.NGINX_PORT })],
      healthCheck: {
        // Answered by nginx itself: the load balancer sends the task IP as host, which Open Forms would refuse.
        path: '/_health/',
        // Healthy after 30 seconds instead of the default 2.5 minutes.
        interval: Duration.seconds(15),
        healthyThresholdCount: 2,
      },
      // Default is 5 minutes; a deploy then waits that long for the old task.
      deregistrationDelay: Duration.minutes(1),
    });
    new ApplicationListenerRule(this, 'listener-rule', {
      listener: props.platform.loadBalancer.listener,
      priority: props.listenerPriority,
      conditions: [ListenerCondition.hostHeaders([props.hostName])],
      action: ListenerAction.forward([targetGroup]),
    });
  }
}
