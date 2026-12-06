import { GemeenteNijmegenCdkApp } from '@gemeentenijmegen/projen-project-type';
import { javascript } from 'projen';
const project = new GemeenteNijmegenCdkApp({
  cdkVersion: '2.189.1',
  deps: [
    '@gemeentenijmegen/projen-project-type',
    '@gemeentenijmegen/cross-region-parameters',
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
