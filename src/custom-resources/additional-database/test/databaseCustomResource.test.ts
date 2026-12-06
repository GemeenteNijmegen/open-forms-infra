import { CdkCustomResourceEvent, Context } from 'aws-lambda';

/**
 * The handler talks to a fake PostgreSQL and fake secrets. It is the only code that drops databases,
 * so these tests check what happens to the data, and that passwords never reach the log.
 */

const ADMIN_PASSWORD = 'admin-password-in-secret';
const OWNER_PASSWORD = "owner-password-with-'quote";
const queries: string[] = [];
let connections = 0;
let existing = false;

jest.mock('@gemeentenijmegen/utils', () => ({
  AWS: {
    getSecret: async (arn: string) => JSON.stringify(arn === 'admin-secret'
      ? { username: 'open_forms_dba', password: ADMIN_PASSWORD }
      : { username: 'open_forms_x', password: OWNER_PASSWORD }),
  },
}));

jest.mock('pg', () => ({
  Client: jest.fn().mockImplementation(() => ({
    connect: async () => { connections++; },
    end: async () => undefined,
    query: async (sql: string) => {
      queries.push(sql.trim());
      return { rowCount: existing ? 1 : 0 };
    },
  })),
}));

const context = { functionName: 'test', awsRequestId: 'request' } as Context;
function event(requestType: 'Create' | 'Delete', removalPolicy: 'retain' | 'destroy') {
  return {
    RequestType: requestType,
    PhysicalResourceId: 'db-open_forms_x',
    LogicalResourceId: 'database',
    ResourceProperties: { ServiceToken: 'token', DatabaseName: 'open_forms_x', UserSecretArn: 'owner-secret', RemovalPolicy: removalPolicy },
  } as unknown as CdkCustomResourceEvent;
}

describe('Database custom resource handler', () => {
  let log = '';
  let handler: (event: CdkCustomResourceEvent, context: Context) => Promise<unknown>;

  beforeAll(() => {
    process.env.ADMIN_CREDENTIALS_ARN = 'admin-secret';
    process.env.DB_HOST = 'localhost';
    process.env.DB_PORT = '5432';
    // TRACE logs the most, including every SQL statement. The logger reads its level when the handler loads, so load it after this.
    process.env.POWERTOOLS_LOG_LEVEL = 'TRACE';
    handler = jest.requireActual('../databaseCustomResource.lambda').handler;
  });

  beforeEach(() => {
    log = '';
    queries.length = 0;
    connections = 0;
    existing = false;
    jest.spyOn(process.stdout, 'write').mockImplementation((chunk) => { log += chunk; return true; });
    jest.spyOn(process.stderr, 'write').mockImplementation((chunk) => { log += chunk; return true; });
  });

  afterEach(() => jest.restoreAllMocks());

  test('removal policy retain: removing the service leaves the database and its owner untouched', async () => {
    existing = true;
    await handler(event('Delete', 'retain'), context);

    expect(connections).toBe(0);
    expect(queries).toEqual([]);
  });

  test('removal policy destroy: removing the service closes connections, then drops the database, then the owner', async () => {
    existing = true;
    await handler(event('Delete', 'destroy'), context);

    const drops = queries.filter(sql => /pg_terminate_backend|^DROP/.test(sql));
    expect(drops).toEqual([
      expect.stringContaining('pg_terminate_backend'),
      'DROP DATABASE "open_forms_x";',
      'DROP OWNED BY "open_forms_x";',
      'DROP USER "open_forms_x";',
    ]);
  });

  test('an existing database is taken over on create, never created again or dropped', async () => {
    existing = true;
    await handler(event('Create', 'destroy'), context);

    expect(queries.some(sql => sql.startsWith('CREATE DATABASE') || sql.startsWith('DROP'))).toBe(false);
  });

  test('passwords never appear in the log, not even at TRACE', async () => {
    await handler(event('Create', 'destroy'), context);
    existing = true;
    await handler(event('Delete', 'destroy'), context);

    expect(queries.some(sql => sql.includes('PASSWORD'))).toBe(true);
    expect(log).toContain('"message":"SQL"');
    expect(log).not.toContain(ADMIN_PASSWORD);
    expect(log).not.toContain('owner-password');
  });
});
