export const inOrder = <T>(items: Iterable<T>, run: (item: T, index: number) => Promise<unknown>) =>
  Array.from(items).reduce<Promise<void>>(async (previous, item, index) => {
    await previous;
    await run(item, index);
  }, Promise.resolve());
