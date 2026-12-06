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
}
