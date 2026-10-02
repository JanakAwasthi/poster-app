/**
 * Chainable PostgREST mock for §91 unit tests.
 *
 * The mobile clients drive Supabase through fluent builders
 * (`from().select().eq().order().limit()` or `.single()`), so the mock
 * records every chained call and settles the await with a configurable
 * result — either a fixed payload or a function of the chain, which lets
 * one table answer differently per query shape (e.g. a head-count with
 * `eq("user_id")` is the viewer's row, without it is the total).
 *
 * Deliberately free of `jest.fn`: this module is required from inside
 * `jest.mock` factories (which are hoisted), so it stays plain data.
 */
export type MockQueryError = { message: string; code?: string };

export type MockQueryResult = {
  data?: unknown;
  error?: MockQueryError | null;
  count?: number | null;
};

export type ChainCall = { method: string; args: unknown[] };

export type RecordedCall = ChainCall & {
  source: "from" | "rpc" | "auth";
  name?: string;
};

export type ResultResolver = (chain: ChainCall[]) => MockQueryResult;

export type TableHandler = MockQueryResult | ResultResolver;

export type SessionLike = {
  user: { id: string };
  access_token?: string;
};

export type SupabaseMockConfig = {
  session?: SessionLike | null;
  tables?: Record<string, TableHandler>;
  rpcs?: Record<string, TableHandler>;
  signInWithIdToken?: (
    options: unknown,
  ) => Promise<{ error: MockQueryError | null }>;
  updateUser?: (options: unknown) => Promise<{ error: MockQueryError | null }>;
};

export type SupabaseMockControls = {
  configure(config: SupabaseMockConfig): void;
  reset(): void;
  /** Every recorded call, newest last. */
  readonly calls: RecordedCall[];
  /** Calls whose `name` (table/rpc) or `method` matches. */
  callsTo(key: string): RecordedCall[];
};

const CHAIN_METHODS = [
  "select",
  "insert",
  "update",
  "upsert",
  "delete",
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "in",
  "is",
  "not",
  "or",
  "order",
  "limit",
  "single",
  "maybeSingle",
] as const;

function settle(
  handler: TableHandler | undefined,
  chain: ChainCall[],
): MockQueryResult {
  if (typeof handler === "function") return handler(chain);
  if (handler) return handler;
  return { data: null, error: null };
}

export type SupabaseMockModule = {
  supabase: unknown;
  _mock: SupabaseMockControls;
};

/**
 * Pull the controls out of a module that was replaced with
 * `jest.mock("@app/lib/supabase/client", () => createSupabaseMock())` —
 * the real module has no `_mock` export, so a plain import would not type.
 */
export function controlsOf(mod: unknown): SupabaseMockControls {
  const controls = (mod as { _mock?: SupabaseMockControls })._mock;
  if (!controls) {
    throw new Error("Module was not mocked with createSupabaseMock().");
  }
  return controls;
}

export function createSupabaseMock(): SupabaseMockModule {
  const calls: RecordedCall[] = [];
  let config: SupabaseMockConfig = {};

  function makeBuilder(source: "from" | "rpc", name: string): unknown {
    const chain: ChainCall[] = [];
    const builder: Record<string, unknown> = {};

    for (const method of CHAIN_METHODS) {
      builder[method] = (...args: unknown[]) => {
        chain.push({ method, args });
        calls.push({ source, name, method, args });
        return builder;
      };
    }

    builder.then = (
      onFulfilled?: (value: MockQueryResult) => unknown,
      onRejected?: (reason: unknown) => unknown,
    ): Promise<unknown> => {
      const handler = source === "rpc" ? config.rpcs?.[name] : config.tables?.[name];
      return Promise.resolve(settle(handler, [...chain])).then(
        onFulfilled,
        onRejected,
      );
    };

    return builder;
  }

  const supabase = {
    from(table: string): unknown {
      return makeBuilder("from", table);
    },
    rpc(name: string, args?: unknown): unknown {
      calls.push({
        source: "rpc",
        name,
        method: "rpc",
        args: args === undefined ? [] : [args],
      });
      return makeBuilder("rpc", name);
    },
    auth: {
      getSession(): Promise<{ data: { session: SessionLike | null } }> {
        calls.push({ source: "auth", method: "getSession", args: [] });
        return Promise.resolve({ data: { session: config.session ?? null } });
      },
      signInWithIdToken(options: unknown): Promise<{ error: MockQueryError | null }> {
        calls.push({ source: "auth", method: "signInWithIdToken", args: [options] });
        if (config.signInWithIdToken) return config.signInWithIdToken(options);
        return Promise.resolve({ error: null });
      },
      updateUser(options: unknown): Promise<{ error: MockQueryError | null }> {
        calls.push({ source: "auth", method: "updateUser", args: [options] });
        if (config.updateUser) return config.updateUser(options);
        return Promise.resolve({ error: null });
      },
      onAuthStateChange(): {
        data: { subscription: { unsubscribe(): void } };
      } {
        calls.push({ source: "auth", method: "onAuthStateChange", args: [] });
        return { data: { subscription: { unsubscribe() {} } } };
      },
      signOut(): Promise<{ error: null }> {
        calls.push({ source: "auth", method: "signOut", args: [] });
        return Promise.resolve({ error: null });
      },
    },
  };

  const _mock: SupabaseMockControls = {
    configure(next: SupabaseMockConfig): void {
      config = next;
      calls.length = 0;
    },
    reset(): void {
      config = {};
      calls.length = 0;
    },
    get calls(): RecordedCall[] {
      return calls;
    },
    callsTo(key: string): RecordedCall[] {
      return calls.filter((call) => call.name === key || call.method === key);
    },
  };

  return { supabase, _mock };
}
