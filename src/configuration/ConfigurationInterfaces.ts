import { Environment } from 'aws-cdk-lib';

export interface Configurable {
  configuration: Configuration;
}

export interface Configuration {
  /**
   * Branch the pipeline is triggered by.
   */
  branch: string;

  /**
   * Name of the AWS environment, used in the pipeline name.
   */
  environmentName: string;

  /**
   * The pipeline runs in this environment.
   *
   * Use this environment for the initial manual deploy.
   */
  buildEnvironment: Required<Environment>;

  /**
   * The pipeline deploys the application stages to this environment.
   */
  deploymentEnvironment: Required<Environment>;

  /**
   * Retention of the automated RDS backups, in days.
   * @default 35
   */
  databaseSnapshotRetentionDays?: number;

  /**
   * Open Forms services on the shared platform. The id is also used for the database, secrets and subdomain.
   * Rules are in ServiceId and checked at synth: lowercase letters, digits and hyphens. Changing it creates a new service.
   */
  openFormsServices?: OpenFormsServiceConfiguration[];
}

export interface OpenFormsServiceConfiguration {
  id: string;
  /**
   * Priority of the rule for this service on the listener of the shared load balancer: 1 to 50000, unique per service.
   * Checked at synth by ListenerPriority.
   */
  listenerPriority: number;
  /**
   * Logical databases of this service on the shared Redis: 0 to 15, each number used once over all services.
   * Checked at synth by RedisDatabase. A database number that moves to another service can still hold keys of the old one.
   */
  redisDatabases: RedisDatabases;
  /**
   * Marks a disposable service: one that lives short on purpose, for example to try a new version for a few days or weeks.
   * Removing it from the configuration also cleans up its database, so no manual work is needed.
   * Without this object the service is permanent, like stable. Every option below has its own default.
   */
  disposable?: DisposableServiceOptions;
}

export interface RedisDatabases {
  /**
   * Django cache, also used for login attempts and locks.
   */
  cache: number;
  /**
   * Celery broker and task results.
   */
  celery: number;
}

export interface DisposableServiceOptions {
  /**
   * Drop the database and its owner when the service is removed from the configuration.
   * Only takes effect after a deployment with this value, before removing the service.
   * @default true
   */
  dropDatabaseOnRemoval?: boolean;
}
