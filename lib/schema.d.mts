type Run = (sql: string, params: unknown[]) => Promise<any>;
export declare const tables: Record<string, { columns: Record<string, string>; primaryKey: string[]; indexes?: Record<string, { columns: string[]; unique?: boolean }> }>;
export declare const defaultSettings: [string, string, number, string][];
export declare const defaultRules: [string, string, string, string, string, number, number][];
export declare const defaultPrograms: unknown[][];
export declare const defaultPartners: unknown[][];
export declare function migrate(run: Run): Promise<string[]>;
