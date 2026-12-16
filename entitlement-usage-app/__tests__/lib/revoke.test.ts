import { describe, expect, it } from 'vitest';
import { buildScript, routineSignature, statementFor, type RolePrivilegeItem } from '../../lib/revoke';

const priv = (over: Partial<RolePrivilegeItem>): RolePrivilegeItem => ({
  kind: 'role_privilege',
  roleKey: 'ANALYST',
  roleType: 'ROLE',
  privilege: 'SELECT',
  grantedOn: 'TABLE',
  rawName: 'Orders',
  tableCatalog: 'SALES',
  tableSchema: 'PUBLIC',
  memberUsers: 3,
  lastUsedByAnyMember: null,
  usedInWindowBy: 0,
  ...over,
});

describe('routineSignature', () => {
  it('keeps argument types only', () => {
    expect(routineSignature('F(A NUMBER(38,0), B VARCHAR):VARCHAR')).toEqual({ name: 'F', args: '(NUMBER(38,0), VARCHAR)' });
    expect(routineSignature('G():NUMBER')).toEqual({ name: 'G', args: '()' });
  });
});

describe('statementFor', () => {
  it('quotes object parts exactly', () => {
    expect(statementFor(priv({})).sql).toBe('REVOKE SELECT ON TABLE "SALES"."PUBLIC"."Orders" FROM ROLE "ANALYST";');
  });
  it('handles account, schema, database role grantees and SNOWFLAKE database roles', () => {
    expect(statementFor(priv({ privilege: 'CREATE DATABASE', grantedOn: 'ACCOUNT', rawName: null })).sql).toBe(
      'REVOKE CREATE DATABASE ON ACCOUNT FROM ROLE "ANALYST";',
    );
    expect(statementFor(priv({ privilege: 'USAGE', grantedOn: 'SCHEMA', rawName: 'RAW', tableSchema: null })).sql).toBe(
      'REVOKE USAGE ON SCHEMA "SALES"."RAW" FROM ROLE "ANALYST";',
    );
    expect(statementFor(priv({ roleKey: 'SALES.READER', roleType: 'DATABASE_ROLE' })).sql).toContain(
      'FROM DATABASE ROLE "SALES"."READER";',
    );
    expect(
      statementFor(priv({ privilege: 'USAGE', grantedOn: 'DATABASE_ROLE', rawName: 'SNOWFLAKE.CORTEX_USER' })).sql,
    ).toBe('REVOKE DATABASE ROLE "SNOWFLAKE"."CORTEX_USER" FROM ROLE "ANALYST";');
  });
  it('never revokes OWNERSHIP or PUBLIC', () => {
    expect(statementFor(priv({ privilege: 'OWNERSHIP' })).sql).toBeNull();
    expect(
      statementFor({ kind: 'role_grant', user: 'U', role: 'PUBLIC', lastNeeded: null, exclusivePrivileges: 0 }).sql,
    ).toBeNull();
  });
  it('escapes embedded quotes', () => {
    expect(statementFor({ kind: 'role_grant', user: 'a"b', role: 'R', lastNeeded: null, exclusivePrivileges: 1 }).sql).toBe(
      'REVOKE ROLE "R" FROM USER "a""b";',
    );
  });
});

describe('buildScript', () => {
  it('comments out privileges other members still use', () => {
    const s = buildScript([priv({ usedInWindowBy: 2 })], { windowDays: 30, generatedAt: '2026-12-10 12:00' });
    expect(s).toContain('-- REVOKE SELECT ON TABLE');
    expect(s).toContain('STILL USED by 2');
  });
});

describe('pending (latency gap)', () => {
  it('comments out a role revoke when the user was active after the object-access cutoff', () => {
    const s = buildScript(
      [{ kind: 'role_grant', user: 'U', role: 'R', lastNeeded: null, exclusivePrivileges: 2, pending: true }],
      { windowDays: 30, generatedAt: 'now', objectAccessCutoff: '2026-12-16 09:00 UTC' },
    );
    expect(s).toContain('-- REVOKE ROLE "R" FROM USER "U";');
    expect(s).toContain('PENDING');
    expect(s).toContain('Object-level access is known up to 2026-12-16 09:00 UTC');
  });
  it('comments out a role privilege revoke when a member is pending', () => {
    const s = buildScript([priv({ pendingMembers: 1 })], { windowDays: 30, generatedAt: 'now' });
    expect(s).toContain('-- REVOKE SELECT ON TABLE');
    expect(s).toContain('PENDING: 1 member(s)');
  });
  it('leaves the statement active when nothing is pending or used', () => {
    const s = buildScript([priv({ pendingMembers: 0 })], { windowDays: 30, generatedAt: 'now' });
    expect(s).toMatch(/^REVOKE SELECT ON TABLE/m);
  });
});

