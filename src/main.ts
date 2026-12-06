import { App } from 'aws-cdk-lib';
import { developmentConfiguration } from './configuration/developmentConfiguration';
import { PipelineStack } from './PipelineStack';
import { Statics } from './Statics';

const app = new App();

new PipelineStack(app, `${Statics.projectName}-pipeline-stack`, {
  env: developmentConfiguration.buildEnvironment,
  configuration: developmentConfiguration,
});

app.synth();
