// What a package registry knows about a library (docs/10 §8.1, docs/04 §4): a one-line description,
// the latest version, the license and the known advisories. Asking is an outside request that
// carries only the ecosystem, the package name and its version (docs/20 §6), so the port starts
// closed: `OfflineRegistry` asks nothing and knows nothing. The open implementation comes with the
// advisory query (A7.8) and is chosen only when the user turns outside requests on.

export interface PackageRef {
  /** `npm`, `pypi` and the other ecosystems the map names. */
  ecosystem: string;
  name: string;
  version?: string;
}

export interface PackageInfo {
  description?: string;
  latest?: string;
  license?: string;
}

export interface Advisory {
  id: string;
  summary?: string;
  /** The registry's own word for it, as given (OSV: `database_specific.severity`); decision 0025 maps it. */
  severity?: string;
}

export interface Registry {
  /** False while outside requests are off: nothing is asked and every answer is empty. */
  readonly online: boolean;
  /** Keyed by `packageKey`; a package the registry does not know is absent. */
  describe(packages: readonly PackageRef[]): Promise<ReadonlyMap<string, PackageInfo>>;
  /** Keyed by `packageKey`; a package without known advisories is absent. */
  advisories(packages: readonly PackageRef[]): Promise<ReadonlyMap<string, readonly Advisory[]>>;
}

export const packageKey = (p: Pick<PackageRef, 'ecosystem' | 'name'>): string => `${p.ecosystem}:${p.name}`;

/** The closed registry: no request leaves the machine and every answer is empty. */
export class OfflineRegistry implements Registry {
  readonly online = false;

  describe(_packages: readonly PackageRef[]): Promise<ReadonlyMap<string, PackageInfo>> {
    return Promise.resolve(new Map());
  }

  advisories(_packages: readonly PackageRef[]): Promise<ReadonlyMap<string, readonly Advisory[]>> {
    return Promise.resolve(new Map());
  }
}
