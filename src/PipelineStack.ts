import { PermissionsBoundaryAspect } from '@gemeentenijmegen/aws-constructs';
import { getNodeVersion } from '@gemeentenijmegen/projen-project-type';
import { Aspects, CfnParameter, Stack, StackProps, Tags, pipelines } from 'aws-cdk-lib';
import { BuildSpec } from 'aws-cdk-lib/aws-codebuild';
import { PipelineType } from 'aws-cdk-lib/aws-codepipeline';
import { Construct } from 'constructs';
import { Configurable } from './configuration/ConfigurationInterfaces';
import { OpenFormsInfraStage } from './OpenFormsInfraStage';
import { ParameterStage } from './ParameterStage';
import { Statics } from './Statics';

export interface PipelineStackProps extends StackProps, Configurable { }

/**
 * No environment, only one environment and aws account.
 * The only pipeline of this project. It runs in the build environment and deploys to the development account only.
 * This project is not meant to deploy to other environments, so there is no pipeline per branch or environment.
 * It builds and synths the project, then updates itself if necessary.
 */
export class PipelineStack extends Stack {
  constructor(scope: Construct, id: string, props: PipelineStackProps) {
    super(scope, id, props);
    Tags.of(this).add('cdkManaged', 'yes');
    Tags.of(this).add('Project', Statics.projectName);
    Aspects.of(this).add(new PermissionsBoundaryAspect());

    /**
     * On first deploy, providing a connectionArn param to cdk deploy is required, so the CodeStar connection can be set up.
     * This connection triggers further deploys on a commit to the configured branch.
     */
    const connectionArn = new CfnParameter(this, 'connectionArn');
    const source = pipelines.CodePipelineSource.connection(Statics.projectRepo, props.configuration.branch, {
      connectionArn: connectionArn.valueAsString,
    });

    const pipeline = this.pipeline(source, props);
    pipeline.addStage(new ParameterStage(this, `${Statics.projectName}-parameters`, {
      env: props.configuration.deploymentEnvironment,
    }));
    pipeline.addStage(new OpenFormsInfraStage(this, Statics.projectName, {
      env: props.configuration.deploymentEnvironment,
      configuration: props.configuration,
    }));
  }

  pipeline(source: pipelines.CodePipelineSource, props: PipelineStackProps): pipelines.CodePipeline {
    const synthStep = new pipelines.ShellStep('Synth', {
      input: source,
      commands: [
        'node -v',
        'npm ci',
        'npm run build',
      ],
    });

    const pipelineName = `${Statics.projectName}-${props.configuration.environmentName}`;
    return new pipelines.CodePipeline(this, pipelineName, {
      pipelineName: pipelineName,
      crossAccountKeys: true,
      synth: synthStep,
      pipelineType: PipelineType.V1,
      synthCodeBuildDefaults: {
        partialBuildSpec: BuildSpec.fromObject({
          phases: {
            install: {
              'runtime-versions': {
                nodejs: getNodeVersion(),
              },
            },
          },
        }),
      },
    });
  }
}
