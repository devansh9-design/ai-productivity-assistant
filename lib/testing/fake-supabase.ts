/**
 * A stand-in for the Supabase client in loader tests. Every query is held until
 * `release()` is called, so a test can check that a loader sends all its reads
 * in one round (none waits on an earlier answer). Answers come from `rows`,
 * keyed by "table" or, to tell queries on one table apart, "table:select".
 */
export function fakeSupabase(rows: Record<string, unknown>) {
  const queries: string[] = [];
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));

  function from(table: string) {
    let select = "*";
    let single = false;
    const answer = async () => {
      await released;
      const data = rows[`${table}:${select}`] ?? rows[table] ?? (single ? null : []);
      return { data, error: null };
    };
    const builder: Record<string, unknown> = {
      select: (columns: string = "*") => {
        select = columns;
        queries.push(`${table}:${columns}`);
        return builder;
      },
      maybeSingle: () => {
        single = true;
        return answer();
      },
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => answer().then(resolve, reject),
    };
    for (const method of ["eq", "in", "is", "not", "gte", "lte", "order", "limit", "or", "returns"]) builder[method] = () => builder;
    return builder;
  }

  return { supabase: { from } as never, queries, release };
}
