import fs from 'node:fs';
import zlib from 'node:zlib';

export interface ZipEntryMeta {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

const MAX_CENTRAL_DIR_BYTES = 64 * 1024 * 1024; // 64 MB ceiling for ZIP Central Directory
const MAX_ENTRY_BYTES = 512 * 1024 * 1024; // 512 MB anti-zip-bomb ceiling per entry

/**
 * Hardened Low-Memory Random-Access ZIP Reader (supports ZIP32 & ZIP64).
 * Validates all offsets/lengths against `fileSize`, prevents uninitialized heap disclosure
 * on truncated entries, and enforces `maxOutputLength` against DEFLATE zip bombs.
 */
export class ZipFileReader {
  private readonly fd: number;
  private readonly fileSize: number;
  public readonly entries = new Map<string, ZipEntryMeta>();
  private closed = false;

  constructor(filePath: string) {
    this.fd = fs.openSync(filePath, 'r');
    try {
      this.fileSize = fs.fstatSync(this.fd).size;
      this.parseCentralDirectory();
    } catch (err) {
      this.close();
      throw err;
    }
  }

  private readExact(length: number, position: number, context: string): Buffer {
    if (
      !Number.isFinite(length) ||
      !Number.isFinite(position) ||
      length < 0 ||
      position < 0 ||
      position + length > this.fileSize
    ) {
      throw new Error(`Pacote .apkg inválido ou truncado (${context}).`);
    }
    const buf = Buffer.alloc(length);
    let totalRead = 0;
    while (totalRead < length) {
      const n = fs.readSync(this.fd, buf, totalRead, length - totalRead, position + totalRead);
      if (n <= 0) break;
      totalRead += n;
    }
    if (totalRead !== length) {
      throw new Error(`Leitura incompleta no pacote .apkg (${context}).`);
    }
    return buf;
  }

  private parseCentralDirectory(): void {
    if (this.fileSize < 22) {
      throw new Error('Arquivo .apkg inválido ou truncado.');
    }

    const tailSize = Math.min(this.fileSize, 65_557);
    const tailOffset = this.fileSize - tailSize;
    const tailBuf = this.readExact(tailSize, tailOffset, 'EOCD tail');

    let eocdPos = -1;
    for (let i = tailSize - 22; i >= 0; i--) {
      if (tailBuf.readUInt32LE(i) === 0x06054b50) {
        const commentLen = tailBuf.readUInt16LE(i + 20);
        if (i + 22 + commentLen === tailSize) {
          eocdPos = i;
          break;
        }
      }
    }
    if (eocdPos === -1) {
      throw new Error('Arquivo .apkg inválido: cabeçalho ZIP EOCD não encontrado.');
    }

    let cdSize = tailBuf.readUInt32LE(eocdPos + 12);
    let cdOffset = tailBuf.readUInt32LE(eocdPos + 16);

    // Check ZIP64 EOCD Locator right before EOCD (20 bytes)
    if (
      eocdPos >= 20 &&
      tailBuf.readUInt32LE(eocdPos - 20) === 0x07064b50
    ) {
      const zip64EocdOffset = Number(tailBuf.readBigUInt64LE(eocdPos - 12));
      const z64Header = this.readExact(56, zip64EocdOffset, 'ZIP64 EOCD');
      if (z64Header.readUInt32LE(0) === 0x06064b50) {
        cdSize = Number(z64Header.readBigUInt64LE(40));
        cdOffset = Number(z64Header.readBigUInt64LE(48));
      }
    }

    if (cdSize > MAX_CENTRAL_DIR_BYTES || cdOffset + cdSize > this.fileSize) {
      throw new Error('Diretório central do pacote .apkg inválido ou excede o limite permitido.');
    }

    const cdBuf = this.readExact(cdSize, cdOffset, 'Central Directory');

    let ptr = 0;
    while (ptr + 46 <= cdSize) {
      const sig = cdBuf.readUInt32LE(ptr);
      if (sig !== 0x02014b50) break;

      const compressionMethod = cdBuf.readUInt16LE(ptr + 10);
      let compressedSize = cdBuf.readUInt32LE(ptr + 20);
      let uncompressedSize = cdBuf.readUInt32LE(ptr + 24);
      const nameLen = cdBuf.readUInt16LE(ptr + 28);
      const extraLen = cdBuf.readUInt16LE(ptr + 30);
      const commentLen = cdBuf.readUInt16LE(ptr + 32);
      let localHeaderOffset = cdBuf.readUInt32LE(ptr + 42);

      if (ptr + 46 + nameLen + extraLen + commentLen > cdSize) {
        throw new Error('Entrada malformada no diretório central do pacote .apkg.');
      }

      const name = cdBuf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');

      // Parse ZIP64 Extra Field (0x0001) if any field overflowed 32-bit
      if (
        compressedSize === 0xffffffff ||
        uncompressedSize === 0xffffffff ||
        localHeaderOffset === 0xffffffff
      ) {
        let ep = ptr + 46 + nameLen;
        const extraEnd = ep + extraLen;
        while (ep + 4 <= extraEnd) {
          const headerId = cdBuf.readUInt16LE(ep);
          const dataSize = cdBuf.readUInt16LE(ep + 2);
          if (headerId === 0x0001) {
            let zp = ep + 4;
            if (uncompressedSize === 0xffffffff && zp + 8 <= ep + 4 + dataSize) {
              uncompressedSize = Number(cdBuf.readBigUInt64LE(zp));
              zp += 8;
            }
            if (compressedSize === 0xffffffff && zp + 8 <= ep + 4 + dataSize) {
              compressedSize = Number(cdBuf.readBigUInt64LE(zp));
              zp += 8;
            }
            if (localHeaderOffset === 0xffffffff && zp + 8 <= ep + 4 + dataSize) {
              localHeaderOffset = Number(cdBuf.readBigUInt64LE(zp));
            }
            break;
          }
          ep += 4 + dataSize;
        }
      }

      if (!name.endsWith('/')) {
        this.entries.set(name, {
          name,
          compressionMethod,
          compressedSize,
          uncompressedSize,
          localHeaderOffset,
        });
      }

      ptr += 46 + nameLen + extraLen + commentLen;
    }
  }

  public has(name: string): boolean {
    return this.entries.has(name);
  }

  public readEntry(name: string, maxOutputBytes = MAX_ENTRY_BYTES): Buffer | null {
    const meta = this.entries.get(name);
    if (!meta) return null;

    const effectiveMax = Math.max(1, Math.min(maxOutputBytes, MAX_ENTRY_BYTES));
    if (meta.compressedSize > effectiveMax || meta.uncompressedSize > effectiveMax) {
      throw new Error(`Entrada "${name}" excede o limite de segurança de ${effectiveMax} bytes.`);
    }

    const localHdr = this.readExact(30, meta.localHeaderOffset, `local header "${name}"`);
    if (localHdr.readUInt32LE(0) !== 0x04034b50) {
      throw new Error(`Cabeçalho local ZIP inválido para entrada "${name}".`);
    }

    const localNameLen = localHdr.readUInt16LE(26);
    const localExtraLen = localHdr.readUInt16LE(28);
    const dataOffset = meta.localHeaderOffset + 30 + localNameLen + localExtraLen;

    const rawBuf = this.readExact(meta.compressedSize, dataOffset, `entry "${name}"`);

    if (meta.compressionMethod === 0) {
      return rawBuf;
    }
    if (meta.compressionMethod === 8) {
      return zlib.inflateRawSync(rawBuf, { maxOutputLength: effectiveMax });
    }
    throw new Error(`Método de compressão ZIP não suportado (${meta.compressionMethod}) em "${name}".`);
  }

  public close(): void {
    if (!this.closed) {
      this.closed = true;
      try {
        fs.closeSync(this.fd);
      } catch {
        // Ignore close errors
      }
    }
  }
}
