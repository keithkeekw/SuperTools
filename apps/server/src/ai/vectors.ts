export function encodeVector(values: number[]): Buffer {
  const array = Float32Array.from(values);
  return Buffer.from(array.buffer, array.byteOffset, array.byteLength);
}

export function decodeVector(blob: Uint8Array): Float32Array {
  const byteLength = blob.byteLength - (blob.byteLength % 4);
  const copy = new Uint8Array(byteLength);
  copy.set(blob.subarray(0, byteLength));
  return new Float32Array(copy.buffer);
}

export function cosineSimilarity(left: Float32Array, right: Float32Array): number {
  if (left.length === 0 || left.length !== right.length) {
    return -1;
  }
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index]!;
    const b = right[index]!;
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }
  if (leftNorm === 0 || rightNorm === 0) {
    return -1;
  }
  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}
