export class Statics {
  static readonly projectName = 'open-forms-infra';
  static readonly projectRepo = 'GemeenteNijmegen/open-forms-infra';

  // MARK: SSM Parameters
  // Managed in the dns-management project
  static readonly ssmAccountHostedZonePath = '/gemeente-nijmegen/account/hostedzone';
  static readonly ssmAccountHostedZoneId = '/gemeente-nijmegen/account/hostedzone/id';
  static readonly ssmAccountHostedZoneName = '/gemeente-nijmegen/account/hostedzone/name';

  /**
   * Stored in us-east-1, read with RemoteParameters from stacks in other regions.
   */
  static readonly ssmWildcardCertificatePath = `/${Statics.projectName}/wildcard-certificate`;
  static readonly ssmWildcardCertificateArn = `/${Statics.projectName}/wildcard-certificate/arn`;

  static readonly _ssmDatabaseCredentials = `/${Statics.projectName}/internal/database/credentials`;
  static readonly _ssmDatabaseArn = `/${Statics.projectName}/internal/database/arn`;
  static readonly _ssmDatabaseHostname = `/${Statics.projectName}/internal/database/hostname`;
  static readonly _ssmDatabasePort = `/${Statics.projectName}/internal/database/port`;
  static readonly _ssmDatabaseSecurityGroup = `/${Statics.projectName}/internal/database/security-group`;
  static readonly _ssmFilesystemArn = `/${Statics.projectName}/internal/filesystem-arn`;
  static readonly _ssmFilesystemSecurityGroupId = `/${Statics.projectName}/internal/filesystem-security-group-id`;
  static readonly _ssmOpenFormsSecretKey = `/${Statics.projectName}/internal/open-forms/secret-key`;
  static readonly _ssmOpenFormsSuperuserCredentials = `/${Statics.projectName}/internal/open-forms/superuser-credentials`;

  // MARK: Environments
  static readonly gnBuildEnvironment = {
    account: '836443378780',
    region: 'eu-central-1',
  };

  static readonly gnOpenFormsDev = {
    account: '614893234438',
    region: 'eu-central-1',
  };

  static databaseCredentialsName(databaseName: string) {
    return `/${Statics.projectName}/internal/database/${databaseName}/credentials`;
  }
}
