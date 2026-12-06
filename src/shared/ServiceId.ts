/**
 * Rules and derived names for the id of an Open Forms service.
 *
 * The id becomes a subdomain, so it follows the rules of a DNS label: lowercase letters, digits and hyphens,
 * not starting or ending with a hyphen. Examples: stable, preview, 4-0-1-ondertekenen.
 * Names for other resources are derived here, so services can use them without checks or conversions of their own.
 */
export class ServiceId {
  // PostgreSQL names are at most 63 characters, and the database name adds open_forms_ (11).
  static readonly MAX_LENGTH = 52;

  /**
   * Throws a clear error for every id that is invalid or used more than once. Run it before any service is built.
   */
  static assertValidList(ids: string[]): void {
    ids.forEach(id => ServiceId.assertValid(id));
    const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
    if (duplicates.length > 0) {
      throw new Error(`Open Forms service id used more than once: ${[...new Set(duplicates)].join(', ')}.`);
    }
  }

  static assertValid(id: string): void {
    if (id.length === 0 || id.length > ServiceId.MAX_LENGTH) {
      throw new Error(`Open Forms service id '${id}' must be 1 to ${ServiceId.MAX_LENGTH} characters long.`);
    }
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(id)) {
      throw new Error(
        `Open Forms service id '${id}' may only contain lowercase letters, digits and hyphens, and may not start or end with a hyphen.`);
    }
  }

  /**
   * Hyphens become underscores: a hyphen in a PostgreSQL name needs quotes in every statement, also in psql.
   * Unique for valid ids, because a valid id has no underscores. Example: 4-0-1-ondertekenen gives open_forms_4_0_1_ondertekenen.
   */
  static toDatabaseName(id: string): string {
    return `open_forms_${id.replace(/-/g, '_')}`;
  }
}
