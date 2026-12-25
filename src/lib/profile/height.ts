/** Height is stored in inches and shown as feet and inches. */
export function splitHeight(total: number): { ft: number; inch: number } {
  const ft = Math.floor(total / 12);
  return { ft, inch: Math.round((total - ft * 12) * 100) / 100 };
}

export function formatHeight(total: number): string {
  const { ft, inch } = splitHeight(total);
  return `${ft} ft ${inch} in`;
}

/** The usual choices plus the saved one, so an unusual saved height still shows and is never changed by itself. */
export function choices(usual: number[], saved: number | undefined): number[] {
  return saved === undefined || usual.includes(saved) ? usual : [...usual, saved].sort((a, b) => a - b);
}
