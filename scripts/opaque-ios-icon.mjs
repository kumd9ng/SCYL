import { deflateSync, inflateSync } from 'node:zlib';

const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  }
  return (value ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const name = Buffer.from(type, 'ascii');
  const output = Buffer.alloc(data.length + 12);
  output.writeUInt32BE(data.length, 0);
  name.copy(output, 4); data.copy(output, 8);
  output.writeUInt32BE(crc32(Buffer.concat([name, data])), output.length - 4);
  return output;
}
function paeth(a, b, c) {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Lossless format conversion only: reject transparency instead of changing pixels. */
export function opaqueIosIcon(input) {
  if (!Buffer.isBuffer(input) || !input.subarray(0, 8).equals(signature)) throw new Error('PNG 아이콘이 아닙니다.');
  const chunks = [];
  for (let offset = 8; offset < input.length;) {
    if (offset + 12 > input.length) throw new Error('PNG 청크가 손상되었습니다.');
    const length = input.readUInt32BE(offset), end = offset + 12 + length;
    if (end > input.length) throw new Error('PNG 청크 길이가 올바르지 않습니다.');
    const type = input.toString('ascii', offset + 4, offset + 8);
    const data = input.subarray(offset + 8, end - 4);
    if (crc32(input.subarray(offset + 4, end - 4)) !== input.readUInt32BE(end - 4)) throw new Error('PNG CRC가 올바르지 않습니다.');
    chunks.push({ type, data }); offset = end;
  }
  const header = chunks[0];
  if (header?.type !== 'IHDR' || header.data.length !== 13 || chunks.at(-1)?.type !== 'IEND') throw new Error('PNG 구조가 올바르지 않습니다.');
  const ihdr = Buffer.from(header.data), width = ihdr.readUInt32BE(0), height = ihdr.readUInt32BE(4);
  if (!width || !height || width * height > 4_194_304 || ihdr[8] !== 8 || ihdr[10] !== 0 || ihdr[11] !== 0 || ihdr[12] !== 0) {
    throw new Error('8비트 비인터레이스 아이콘만 형식 변환합니다.');
  }
  if (ihdr[9] === 2 && !chunks.some(item => item.type === 'tRNS')) return input;
  if (ihdr[9] !== 6) throw new Error('RGBA 아이콘만 RGB로 형식 변환합니다.');
  const stride = width * 4;
  const raw = inflateSync(Buffer.concat(chunks.filter(item => item.type === 'IDAT').map(item => item.data)), { maxOutputLength: (stride + 1) * height });
  if (raw.length !== (stride + 1) * height) throw new Error('PNG 픽셀 데이터 길이가 올바르지 않습니다.');
  const rgba = Buffer.alloc(stride * height);
  const rgb = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    if (filter > 4) throw new Error('알 수 없는 PNG 필터입니다.');
    for (let x = 0; x < stride; x++) {
      const index = y * stride + x;
      const left = x >= 4 ? rgba[index - 4] : 0, above = y ? rgba[index - stride] : 0;
      const upperLeft = y && x >= 4 ? rgba[index - stride - 4] : 0;
      const predictor = [0, left, above, Math.floor((left + above) / 2), paeth(left, above, upperLeft)][filter];
      rgba[index] = raw[y * (stride + 1) + x + 1] + predictor;
    }
    for (let x = 0; x < width; x++) {
      const pixel = y * stride + x * 4;
      if (rgba[pixel + 3] !== 255) throw new Error('투명 픽셀이 있어 원본을 변경하지 않고 중단합니다.');
      rgba.copy(rgb, y * (width * 3 + 1) + 1 + x * 3, pixel, pixel + 3);
    }
  }
  ihdr[9] = 2;
  const colorMetadata = chunks.filter(item => ['cHRM', 'gAMA', 'iCCP', 'sRGB', 'pHYs'].includes(item.type));
  return Buffer.concat([signature, chunk('IHDR', ihdr), ...colorMetadata.map(item => chunk(item.type, item.data)), chunk('IDAT', deflateSync(rgb, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
