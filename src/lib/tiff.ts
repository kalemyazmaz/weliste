// En küçük, bağımlılıksız TIFF kodlayıcı: sıkıştırmasız 8 bit RGB, tek şerit, DPI etiketli (baskı merkezleri için).
// Piksel verisi RGBA bantlar hâlinde verilir; bellek tepe değerini düşük tutmak için satır satır yazılır.

const HEADER = 8;
const TAGS = 13;
const IFD = 2 + TAGS * 12 + 4;

export function tiffSize(width: number, height: number): number {
  return HEADER + IFD + 6 + 16 + width * height * 3;
}

// Başlığı ve dizini yazar; döndürdüğü nesneyle RGBA bantları eklenir.
export function createTiff(width: number, height: number, dpi: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new Error("size");
  const total = tiffSize(width, height);
  const buf = new Uint8Array(total);
  const v = new DataView(buf.buffer);
  const bpsOff = HEADER + IFD;
  const xresOff = bpsOff + 6;
  const yresOff = xresOff + 8;
  const dataOff = yresOff + 8;
  v.setUint8(0, 0x49); v.setUint8(1, 0x49); v.setUint16(2, 42, true); v.setUint32(4, HEADER, true);
  let p = HEADER;
  v.setUint16(p, TAGS, true); p += 2;
  const tag = (id: number, type: number, count: number, value: number) => {
    v.setUint16(p, id, true); v.setUint16(p + 2, type, true); v.setUint32(p + 4, count, true);
    if (type === 3 && count === 1) v.setUint16(p + 8, value, true); else v.setUint32(p + 8, value, true);
    p += 12;
  };
  tag(256, 4, 1, width);          // ImageWidth
  tag(257, 4, 1, height);         // ImageLength
  tag(258, 3, 3, bpsOff);         // BitsPerSample 8,8,8
  tag(259, 3, 1, 1);              // Compression: yok
  tag(262, 3, 1, 2);              // Photometric: RGB
  tag(273, 4, 1, dataOff);        // StripOffsets
  tag(277, 3, 1, 3);              // SamplesPerPixel
  tag(278, 4, 1, height);         // RowsPerStrip
  tag(279, 4, 1, width * height * 3); // StripByteCounts
  tag(282, 5, 1, xresOff);        // XResolution
  tag(283, 5, 1, yresOff);        // YResolution
  tag(284, 3, 1, 1);              // PlanarConfiguration: chunky
  tag(296, 3, 1, 2);              // ResolutionUnit: inç
  v.setUint32(p, 0, true);        // sonraki IFD yok
  v.setUint16(bpsOff, 8, true); v.setUint16(bpsOff + 2, 8, true); v.setUint16(bpsOff + 4, 8, true);
  v.setUint32(xresOff, Math.round(dpi), true); v.setUint32(xresOff + 4, 1, true);
  v.setUint32(yresOff, Math.round(dpi), true); v.setUint32(yresOff + 4, 1, true);
  let row = 0;
  return {
    // rgba: width × rows × 4 bayt (canvas getImageData verisi)
    addRows(rgba: Uint8ClampedArray | Uint8Array, rows: number) {
      if (row + rows > height || rgba.length < width * rows * 4) throw new Error("rows");
      let o = dataOff + row * width * 3;
      for (let i = 0, n = width * rows * 4; i < n; i += 4) { buf[o++] = rgba[i]; buf[o++] = rgba[i + 1]; buf[o++] = rgba[i + 2]; }
      row += rows;
    },
    done(): Uint8Array {
      if (row !== height) throw new Error("incomplete");
      return buf;
    },
  };
}
