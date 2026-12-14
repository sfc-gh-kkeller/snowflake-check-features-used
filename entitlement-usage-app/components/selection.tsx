'use client';

import { createContext, useCallback, useContext, useMemo, useState } from 'react';

export type RoleGrantRef = { user: string; role: string };
export type RolePrivRef = { roleKey: string; privilege: string; grantedOn: string; objectFqn: string | null };
export type EntitlementRef = { id: string; user: string; label: string };

type Selection = {
  roleGrants: Map<string, RoleGrantRef>;
  rolePrivileges: Map<string, RolePrivRef>;
  entitlements: Map<string, EntitlementRef>;
};

export const keyOfGrant = (g: RoleGrantRef) => `${g.user}\u0000${g.role}`;
export const keyOfPriv = (p: RolePrivRef) => `${p.roleKey}\u0000${p.privilege}\u0000${p.grantedOn}\u0000${p.objectFqn ?? ''}`;

type Ctx = Selection & {
  count: number;
  toggleGrant: (g: RoleGrantRef, on: boolean) => void;
  togglePriv: (p: RolePrivRef, on: boolean) => void;
  toggleEntitlement: (e: EntitlementRef, on: boolean) => void;
  clear: () => void;
};

const SelectionContext = createContext<Ctx | null>(null);

function toggled<K, V>(m: Map<K, V>, key: K, value: V, on: boolean): Map<K, V> {
  const next = new Map(m);
  if (on) next.set(key, value);
  else next.delete(key);
  return next;
}

/** The "change order": everything the reviewer has ticked across tabs, for one REVOKE script. */
export function SelectionProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<Selection>({
    roleGrants: new Map(),
    rolePrivileges: new Map(),
    entitlements: new Map(),
  });
  const toggleGrant = useCallback(
    (g: RoleGrantRef, on: boolean) => setState((s) => ({ ...s, roleGrants: toggled(s.roleGrants, keyOfGrant(g), g, on) })),
    [],
  );
  const togglePriv = useCallback(
    (p: RolePrivRef, on: boolean) =>
      setState((s) => ({ ...s, rolePrivileges: toggled(s.rolePrivileges, keyOfPriv(p), p, on) })),
    [],
  );
  const toggleEntitlement = useCallback(
    (e: EntitlementRef, on: boolean) =>
      setState((s) => ({ ...s, entitlements: toggled(s.entitlements, e.id, e, on) })),
    [],
  );
  const clear = useCallback(
    () => setState({ roleGrants: new Map(), rolePrivileges: new Map(), entitlements: new Map() }),
    [],
  );
  const value = useMemo<Ctx>(
    () => ({
      ...state,
      count: state.roleGrants.size + state.rolePrivileges.size + state.entitlements.size,
      toggleGrant,
      togglePriv,
      toggleEntitlement,
      clear,
    }),
    [state, toggleGrant, togglePriv, toggleEntitlement, clear],
  );
  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}

export function useSelection(): Ctx {
  const ctx = useContext(SelectionContext);
  if (!ctx) throw new Error('useSelection must be used inside SelectionProvider');
  return ctx;
}
