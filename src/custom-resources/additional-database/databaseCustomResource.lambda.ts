import { Logger } from '@aws-lambda-powertools/logger';
import { AWS } from '@gemeentenijmegen/utils';
import { CdkCustomResourceEvent, CdkCustomResourceResponse, Context } from 'aws-lambda';
import { Client, QueryResult } from 'pg';

/**
 * Creates or drops one database with its own owner on the shared RDS instance.
 * One handler serves all services, so the database comes with the event. See README.md.
 *
 * Resource properties: DatabaseName, UserSecretArn (secret with { username, password } of the owner), RemovalPolicy.
 * Environment variables:
 * - ADMIN_CREDENTIALS_ARN: secret with { username, password } of the admin user
 * - DB_HOST, DB_PORT: endpoint of the RDS instance
 * - DB_ADMIN_DATABASE: existing database to connect to, for example postgres
 *
 * Errors are thrown, not returned: the custom resource provider only reports a failure to CloudFormation when the handler throws.
 * Every error message starts with the database and the step, because CloudFormation shows only that message in the stack events.
 */

const logger = new Logger({ serviceName: 'database-provider' });

// Fail fast with a clear message instead of a Lambda timeout after 5 minutes when the database cannot be reached.
const CONNECTION_TIMEOUT_MS = 10_000;
const QUERY_TIMEOUT_MS = 60_000;

export async function handler(event: CdkCustomResourceEvent, context: Context): Promise<CdkCustomResourceResponse> {
  logger.addContext(context);
  try {
    const dbName = requiredProperty(event, 'DatabaseName');
    const userSecretArn = requiredProperty(event, 'UserSecretArn');
    const removalPolicy = String(event.ResourceProperties.RemovalPolicy ?? 'retain').toLowerCase();
    logger.appendKeys({ requestType: event.RequestType, database: dbName, logicalResourceId: event.LogicalResourceId });
    logger.info('Event received', {
      physicalResourceId: 'PhysicalResourceId' in event ? event.PhysicalResourceId : undefined,
      removalPolicy,
      revision: event.ResourceProperties.Revision,
    });
    // The framework replaced ResponseURL before calling this handler, so the event holds no way to answer CloudFormation.
    logger.trace('Full event', { event });

    if (event.RequestType === 'Update' && event.OldResourceProperties.DatabaseName !== dbName) {
      logger.info('Database name changed: a new database is created, CloudFormation deletes the old resource afterwards', {
        oldDatabase: event.OldResourceProperties.DatabaseName,
      });
    }

    const result = event.RequestType === 'Delete'
      ? await onDelete(dbName, userSecretArn, removalPolicy)
      : await onCreateOrUpdate(dbName, userSecretArn);
    logger.info('Event handled', { physicalResourceId: result.PhysicalResourceId });
    return result;
  } catch (error) {
    logger.error('Event failed', error as Error);
    throw error;
  } finally {
    logger.resetKeys();
  }
}

async function onCreateOrUpdate(dbName: string, userSecretArn: string): Promise<CdkCustomResourceResponse> {
  const { username, password } = await step(dbName, 'read owner secret', () => fetchCredentials(userSecretArn));
  logger.appendKeys({ owner: username });
  const adminClient = await connect(dbName);
  try {
    await step(dbName, 'create or update owner', () => ensureUser(adminClient, username, password));
    const exists = await step(dbName, 'check database', () => databaseExists(adminClient, dbName));
    if (exists) {
      logger.info('Database already exists, taking it over');
    } else {
      await step(dbName, 'create database', () => createDatabase(adminClient, dbName, username));
    }
  } finally {
    await adminClient.end();
  }
  await step(dbName, 'set permissions', () => setupDatabasePermissions(dbName, username));
  return response(dbName);
}

async function onDelete(dbName: string, userSecretArn: string, removalPolicy: string): Promise<CdkCustomResourceResponse> {
  if (removalPolicy !== 'destroy') {
    logger.info('Removal policy is not destroy: database and owner are kept');
    return response(dbName);
  }
  const { username } = await step(dbName, 'read owner secret', () => fetchCredentials(userSecretArn));
  logger.appendKeys({ owner: username });
  const adminClient = await connect(dbName);
  try {
    await step(dbName, 'terminate connections', () => terminateConnections(adminClient, dbName));
    await step(dbName, 'drop database', () => dropDatabase(adminClient, dbName));
    await step(dbName, 'drop owner', () => dropUser(adminClient, username));
  } finally {
    await adminClient.end();
  }
  return response(dbName);
}

/**
 * Runs one step and logs its result and duration.
 * A failure is logged with the full error and rethrown with the database and step in front of the message.
 */
async function step<T>(dbName: string, name: string, action: () => Promise<T>): Promise<T> {
  const start = Date.now();
  try {
    const result = await action();
    // Only simple results such as 'created' are logged: objects like a database client or a secret may hold a password.
    const loggedResult = ['string', 'number', 'boolean'].includes(typeof result) ? result : undefined;
    logger.info(`Step done: ${name}`, { step: name, durationMs: Date.now() - start, result: loggedResult });
    return result;
  } catch (error) {
    logger.error(`Step failed: ${name}`, { step: name, durationMs: Date.now() - start, error: error as Error });
    throw new Error(`Database ${dbName}: ${name} failed: ${describe(error)}`);
  }
}

// PostgreSQL errors carry a code such as 42501 (insufficient privilege); it makes a message searchable.
function describe(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { code?: string }).code;
    return code ? `${error.message} (code ${code})` : error.message;
  }
  return String(error);
}

function requiredProperty(event: CdkCustomResourceEvent, name: string): string {
  const value = event.ResourceProperties[name];
  if (!value) {
    throw new Error(`Resource property ${name} is missing.`);
  }
  return value;
}

async function connect(dbName: string, database?: string): Promise<Client> {
  const target = `${process.env.DB_HOST}:${process.env.DB_PORT}/${database ?? process.env.DB_ADMIN_DATABASE ?? 'postgres'}`;
  return step(dbName, `connect to ${target}`, async () => {
    const credentials = await fetchCredentials(process.env.ADMIN_CREDENTIALS_ARN!);
    const client = new Client({
      user: credentials.username,
      password: credentials.password,
      host: process.env.DB_HOST!,
      port: parseInt(process.env.DB_PORT!),
      database: database ?? process.env.DB_ADMIN_DATABASE ?? 'postgres',
      // The database requires SSL. The certificate is not verified: both ends are inside the VPC.
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
      query_timeout: QUERY_TIMEOUT_MS,
    });
    try {
      await client.connect();
    } catch (error) {
      if (describe(error).includes('timeout')) {
        throw new Error(`no answer within ${CONNECTION_TIMEOUT_MS / 1000} s, check the security group of the database and the network route`);
      }
      throw error;
    }
    return client;
  });
}

async function fetchCredentials(secretArn: string): Promise<{ username: string; password: string }> {
  const credentials = JSON.parse(await AWS.getSecret(secretArn));
  if (!credentials.username || !credentials.password) {
    throw new Error(`Secret ${secretArn} does not contain username and password.`);
  }
  return credentials;
}

async function databaseExists(client: Client, name: string): Promise<boolean> {
  const result = await query(client, 'SELECT 1 FROM pg_catalog.pg_database WHERE datname = $1', [name]);
  return (result.rowCount ?? 0) > 0;
}

// DDL statements do not support bind parameters, so identifiers are checked with sanitizeIdentifier.
async function createDatabase(client: Client, name: string, owner: string): Promise<void> {
  await query(client, `CREATE DATABASE "${sanitizeIdentifier(name)}" OWNER "${sanitizeIdentifier(owner)}";`);
}

/**
 * Creates the owner if needed and sets its password to the value in the secret.
 * Returns whether the owner was created, for the log.
 */
async function ensureUser(client: Client, username: string, password: string): Promise<'created' | 'existed'> {
  const safeUsername = sanitizeIdentifier(username);
  const existing = await query(client, 'SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = $1', [safeUsername]);
  const existed = (existing.rowCount ?? 0) > 0;
  if (!existed) {
    await query(client, `CREATE USER "${safeUsername}";`);
  }
  // ALTER USER does not accept a bind parameter for the password, so the value is escaped as a literal.
  const sql = `ALTER USER "${safeUsername}" WITH PASSWORD`;
  await query(client, `${sql} ${escapeLiteral(password)};`, [], `${sql} ***;`);
  // The admin needs membership of the role to create a database owned by it.
  await query(client, `GRANT "${safeUsername}" TO CURRENT_USER;`);
  return existed ? 'existed' : 'created';
}

async function setupDatabasePermissions(dbName: string, username: string): Promise<void> {
  const safeDbName = sanitizeIdentifier(dbName);
  const safeUsername = sanitizeIdentifier(username);
  const dbClient = await connect(dbName, safeDbName);
  try {
    await query(dbClient, `GRANT ALL ON SCHEMA public TO "${safeUsername}";`);
    await query(dbClient, `ALTER SCHEMA public OWNER TO "${safeUsername}";`);
    await query(dbClient, `ALTER DATABASE "${safeDbName}" OWNER TO "${safeUsername}";`);
  } finally {
    await dbClient.end();
  }
}

/**
 * Returns the number of terminated connections, for the log.
 */
async function terminateConnections(client: Client, dbName: string): Promise<number> {
  const result = await query(client,
    'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
    [sanitizeIdentifier(dbName)],
  );
  return result.rowCount ?? 0;
}

/**
 * Returns whether the database existed, for the log.
 */
async function dropDatabase(client: Client, dbName: string): Promise<'dropped' | 'did not exist'> {
  if (!(await databaseExists(client, dbName))) {
    return 'did not exist';
  }
  await query(client, `DROP DATABASE "${sanitizeIdentifier(dbName)}";`);
  return 'dropped';
}

/**
 * Returns whether the owner existed, for the log.
 */
async function dropUser(client: Client, username: string): Promise<'dropped' | 'did not exist'> {
  const safeUsername = sanitizeIdentifier(username);
  const existing = await query(client, 'SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = $1', [safeUsername]);
  if ((existing.rowCount ?? 0) === 0) {
    return 'did not exist';
  }
  await query(client, `DROP OWNED BY "${safeUsername}";`);
  await query(client, `DROP USER "${safeUsername}";`);
  return 'dropped';
}

/**
 * Runs one SQL statement and logs it at TRACE. Pass loggedSql when the statement holds a secret, such as a password.
 */
async function query(client: Client, sql: string, values: unknown[] = [], loggedSql = sql): Promise<QueryResult> {
  logger.trace('SQL', { sql: loggedSql.trim(), values });
  return client.query(sql, values);
}

// Only letters, digits, underscores and hyphens, to prevent injection in DDL statements.
function sanitizeIdentifier(value: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(value)) {
    throw new Error(`Invalid identifier '${value}': only letters, digits, underscores and hyphens are allowed.`);
  }
  return value;
}

function escapeLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function response(dbName: string): CdkCustomResourceResponse {
  return { PhysicalResourceId: `db-${dbName}` };
}
