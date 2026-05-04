import { promises as fs } from "fs";

/** 解压路由用的格式分类（由文件头魔数与扩展名推断）。 */
export type DetectedArchiveFormat =
  | "zip"
  | "sevenZip"
  | "rar"
  | "gzip"
  | "tar"
  | "xz"
  | "bzip2"
  | "unknown";

const PROBE_BYTES = 512;

/** 读取文件头用于魔数识别（最多 512 字节）。 */
export async function readArchiveProbe(filePath: string): Promise<Buffer> {
  const stat = await fs.stat(filePath);
  if (stat.size === 0) {
    return Buffer.alloc(0);
  }
  const len = Math.min(PROBE_BYTES, stat.size);
  const buf = Buffer.alloc(len);
  const fh = await fs.open(filePath, "r");
  try {
    await fh.read(buf, 0, len, 0);
  } finally {
    await fh.close();
  }
  return buf;
}

function isUstarTar(head: Buffer): boolean {
  if (head.length < 263) return false;
  const tag = head.subarray(257, 263);
  // "ustar\0" 或 "ustar "
  return (
    tag[0] === 0x75 &&
    tag[1] === 0x73 &&
    tag[2] === 0x74 &&
    tag[3] === 0x61 &&
    tag[4] === 0x72
  );
}

function magicZip(head: Buffer): boolean {
  if (head.length < 2) return false;
  if (head[0] !== 0x50 || head[1] !== 0x4b) return false;
  if (head.length >= 4) {
    const a = head[2];
    const b = head[3];
    if (a === 0x03 && b === 0x04) return true;
    if (a === 0x05 && b === 0x06) return true;
    if (a === 0x07 && b === 0x08) return true;
    if (a === 0x01 && b === 0x02) return true;
  }
  return true;
}

/** 根据文件头（及必要时扩展名）解析压缩格式；未知时再用扩展名兜底。 */
export function resolveArchiveFormat(
  head: Buffer,
  fileName: string,
): DetectedArchiveFormat {
  const n = head.length;

  if (
    n >= 6 &&
    head[0] === 0x37 &&
    head[1] === 0x7a &&
    head[2] === 0xbc &&
    head[3] === 0xaf &&
    head[4] === 0x27 &&
    head[5] === 0x1c
  ) {
    return "sevenZip";
  }

  if (
    n >= 7 &&
    head[0] === 0x52 &&
    head[1] === 0x61 &&
    head[2] === 0x72 &&
    head[3] === 0x21 &&
    head[4] === 0x1a &&
    head[5] === 0x07
  ) {
    return "rar";
  }

  if (magicZip(head)) {
    return "zip";
  }

  if (
    n >= 6 &&
    head[0] === 0xfd &&
    head[1] === 0x37 &&
    head[2] === 0x7a &&
    head[3] === 0x38 &&
    head[4] === 0x5a &&
    head[5] === 0x00
  ) {
    return "xz";
  }

  if (n >= 3 && head[0] === 0x42 && head[1] === 0x5a && head[2] === 0x68) {
    return "bzip2";
  }

  if (n >= 2 && head[0] === 0x1f && head[1] === 0x8b) {
    return "gzip";
  }

  // 裸 LZMA 流（非 7z 容器），7za 可解压
  if (n >= 3 && head[0] === 0x5d && head[1] === 0x00 && head[2] === 0x00) {
    return "sevenZip";
  }

  if (isUstarTar(head)) {
    return "tar";
  }

  return inferArchiveFormatFromExtension(fileName);
}

function inferArchiveFormatFromExtension(
  fileName: string,
): DetectedArchiveFormat {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".tar.gz") || lower.endsWith(".tgz")) {
    return "gzip";
  }
  if (
    lower.endsWith(".tar.bz2") ||
    lower.endsWith(".tbz2") ||
    lower.endsWith(".tbz")
  ) {
    return "bzip2";
  }
  if (lower.endsWith(".tar.xz") || lower.endsWith(".txz")) {
    return "xz";
  }
  if (lower.endsWith(".zip")) {
    return "zip";
  }
  if (lower.endsWith(".7z")) {
    return "sevenZip";
  }
  if (lower.endsWith(".rar")) {
    return "rar";
  }
  if (lower.endsWith(".tar")) {
    return "tar";
  }
  if (lower.endsWith(".gz")) {
    return "gzip";
  }
  if (lower.endsWith(".xz")) {
    return "xz";
  }
  if (lower.endsWith(".bz2") || lower.endsWith(".bzip2")) {
    return "bzip2";
  }
  return "unknown";
}

/**
 * 若「专用解压」失败，是否可用 7za 再试一次。
 * 已走 7z 主路径的格式（含未识别时强试）、RAR、ZIP（ZIP 已在步骤内试过 unzipper + 7za）不再重复尝试。
 */
export function canFallbackTo7z(format: DetectedArchiveFormat): boolean {
  return (
    format !== "sevenZip" &&
    format !== "xz" &&
    format !== "bzip2" &&
    format !== "rar" &&
    format !== "unknown" &&
    format !== "zip"
  );
}
