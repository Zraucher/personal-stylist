export type LabPiece = { id: string; name: string | null; category: string | null; subcategory: string | null; colors: Array<{ name: string; hex?: string }>; url: string | null };

export const pieceName = (p: LabPiece) => p.name ?? p.subcategory ?? p.category ?? "piece";
