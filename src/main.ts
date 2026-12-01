import { App } from 'aws-cdk-lib';
import { configuration } from './Configuration';
import { PipelineStack } from './PipelineStack';
import { Statics } from './Statics';

const app = new App();

new PipelineStack(app, `${Statics.projectName}-pipeline-stack`, {
  env: configuration.buildEnvironment,
  configuration: configuration,
});

app.synth();
