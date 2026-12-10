import { GemeenteNijmegenCdkApp } from '@gemeentenijmegen/projen-project-type';
import { javascript } from 'projen';
const project = new GemeenteNijmegenCdkApp({
  cdkVersion: '2.189.1',
  deps: [
    '@aws-lambda-powertools/logger',
    '@aws-sdk/client-dynamodb',
    '@aws-sdk/client-ec2',
    '@aws-sdk/client-ecs',
    '@gemeentenijmegen/projen-project-type',
    '@gemeentenijmegen/cross-region-parameters',
    '@gemeentenijmegen/utils',
    '@types/aws-lambda',
    '@types/pg',
    'pg',
  ],
  devDeps: [
    'aws-sdk-client-mock',
  ],
  name: 'open-forms-infra',
  packageManager: javascript.NodePackageManager.NPM,
  projenrcTs: true,
  enableAutoMergeDependencies: false,
  depsUpgradeOptions: {
    workflowOptions: {
      branches: ['main'],
    },
  },
});
project.synth();
