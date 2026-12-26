/** #955 Compare folders: what two folders have in common, by name and size. Pure. */
export type Compared = 'same' | 'different' | 'only-here';
type Entry = { id: string; name: string; bytes: number };

/** For every file of `here`: whether `there` has it too (capitals don't matter), and with the same size. */
export function compareWith(here: readonly Entry[], there: readonly Entry[]): Map<string, Compared> {
  const sizes = new Map<string, number>();
  for (const file of there) sizes.set(file.name.toLocaleLowerCase(), file.bytes);
  return new Map(
    here.map((file) => {
      const other = sizes.get(file.name.toLocaleLowerCase());
      return [file.id, other === undefined ? 'only-here' : other === file.bytes ? 'same' : 'different'] as const;
    }),
  );
}
