// Half of a two-part character (a "lone surrogate") can arrive in text from an editor, an API client, a feed or a network's reply.
// Prisma's query engine refuses the whole query ("surrogate in hex escape"), so a post holding one could not be saved: the request
// ended in a 500. Each one is replaced with U+FFFD, the standard replacement character. With the `u` flag a properly paired
// surrogate is a single code point, so emoji and other such characters are never matched.
const LONE_SURROGATE = /\p{Surrogate}/gu;

// Returns the value itself when there is nothing to repair, so dates, decimals and Prisma's own marker objects pass through
// untouched.
export function toWellFormedDeep<T>(value: T): T {
  if (typeof value === 'string') {
    return value.replace(LONE_SURROGATE, '�') as T;
  }
  if (
    !value ||
    typeof value !== 'object' ||
    value instanceof Date ||
    ArrayBuffer.isView(value)
  ) {
    return value;
  }

  let changed = false;
  const entries = Object.entries(value).map(([key, item]) => {
    const newKey = key.replace(LONE_SURROGATE, '�');
    const newItem = toWellFormedDeep(item);
    changed = changed || newKey !== key || newItem !== item;
    return [newKey, newItem] as const;
  });
  if (!changed) {
    return value;
  }
  return (
    Array.isArray(value)
      ? entries.map(([, item]) => item)
      : Object.fromEntries(entries)
  ) as T;
}
