import { Environment } from 'aws-cdk-lib';
import { Statics } from './Statics';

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

// This project only has a development environment: main deploys to gn-open-forms-dev.
export const configuration: Configuration = {
  branch: 'main',
  environmentName: 'development',
  buildEnvironment: Statics.gnBuildEnvironment,
  deploymentEnvironment: Statics.gnOpenFormsDev,
};
