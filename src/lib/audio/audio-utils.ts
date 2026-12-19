export function identityCurve(): Float32Array<ArrayBuffer> {
  const c = new Float32Array(256) as Float32Array<ArrayBuffer>
  for (let i = 0; i < 256; i++) c[i] = i / 127.5 - 1
  return c
}
