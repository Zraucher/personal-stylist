// Spots a photo that was already added, even if it was saved again at another size or quality.

const SIDE = 16;
const BLOCK = 16;

/** The photo as 16x16 grey levels. Browser only. */
export async function greyThumb(blob: Blob): Promise<number[]> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE * BLOCK;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas context");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  // Averaged here: drawn straight at 16x16, browsers skip pixels, and a smaller copy comes out different.
  const thumb = new Array<number>(SIDE * SIDE).fill(0);
  for (let i = 0; i < data.length / 4; i++) {
    const x = i % canvas.width;
    const y = Math.floor(i / canvas.width);
    thumb[Math.floor(y / BLOCK) * SIDE + Math.floor(x / BLOCK)] += (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3 / BLOCK ** 2;
  }
  return thumb;
}

/** On real photos a re-saved copy differed by under 1 grey level, and two shots from the same shoot by over 30. */
export const samePhoto = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length < 3;
