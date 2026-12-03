import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const UPLOADS_DIR = path.resolve(__dirname, '../../uploads');
export const PRIVATE_DOCS_DIR = path.resolve(__dirname, '../../private_docs');

for (const dir of [UPLOADS_DIR, PRIVATE_DOCS_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const ALLOWED_DOC_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);
const ALLOWED_DOC_EXTS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);

function detectMagicByteType(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, buf, 0, 16, 0);
    fs.closeSync(fd);
    if (bytesRead < 4) return null;

    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return { ext: '.jpg', mime: 'image/jpeg', kind: 'image' };
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytesRead >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    ) {
      return { ext: '.png', mime: 'image/png', kind: 'image' };
    }
    // WebP: RIFF....WEBP
    if (
      bytesRead >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return { ext: '.webp', mime: 'image/webp', kind: 'image' };
    }
    // PDF: %PDF-
    if (bytesRead >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') {
      return { ext: '.pdf', mime: 'application/pdf', kind: 'document' };
    }

    return null;
  } catch {
    return null;
  }
}

export function cleanupFiles(files) {
  for (const file of files) {
    try {
      if (file?.path && fs.existsSync(file.path)) {
        fs.unlinkSync(file.path);
      }
    } catch {
      // Ignore cleanup errors
    }
  }
}

export function collectUploadedFiles(req) {
  const list = [];
  if (req.file) list.push(req.file);
  if (Array.isArray(req.files)) list.push(...req.files);
  else if (req.files && typeof req.files === 'object') {
    for (const arr of Object.values(req.files)) {
      if (Array.isArray(arr)) list.push(...arr);
    }
  }
  return list;
}

export function validateMagicBytes(files, { allowPdf = false } = {}) {
  for (const file of files) {
    const detected = detectMagicByteType(file.path);
    if (!detected) {
      cleanupFiles(files);
      return {
        valid: false,
        error: 'Uploaded file content does not match an allowed image or PDF format.',
      };
    }
    if (!allowPdf && detected.kind !== 'image') {
      cleanupFiles(files);
      return {
        valid: false,
        error: 'Only genuine JPG, PNG, or WebP images are permitted here.',
      };
    }
  }
  return { valid: true };
}

function makeStorage(targetDir, allowedExts) {
  return multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, targetDir);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(path.basename(file.originalname || '')).toLowerCase();
      const safeExt = allowedExts.has(ext) ? ext : '.bin';
      cb(null, `${crypto.randomUUID()}${safeExt}`);
    },
  });
}

function imageFilter(_req, file, cb) {
  const ext = path.extname(path.basename(file.originalname || '')).toLowerCase();
  if (ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype) && ALLOWED_IMAGE_EXTS.has(ext)) {
    cb(null, true);
  } else {
    cb(new Error('Only JPG, PNG, and WebP images up to 5 MB are allowed.'));
  }
}

function documentFilter(_req, file, cb) {
  const ext = path.extname(path.basename(file.originalname || '')).toLowerCase();
  if (ALLOWED_DOC_MIME_TYPES.has(file.mimetype) && ALLOWED_DOC_EXTS.has(ext)) {
    cb(null, true);
  } else {
    cb(new Error('Only PDF, JPG, PNG, and WebP files up to 5 MB are allowed.'));
  }
}

export const uploadImages = multer({
  storage: makeStorage(UPLOADS_DIR, ALLOWED_IMAGE_EXTS),
  fileFilter: imageFilter,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 5,
  },
});

export const uploadDocuments = multer({
  storage: makeStorage(PRIVATE_DOCS_DIR, ALLOWED_DOC_EXTS),
  fileFilter: documentFilter,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 2,
  },
});

export function withValidatedImages(multerMiddleware) {
  return (req, res, next) => {
    multerMiddleware(req, res, (err) => {
      if (err) {
        return res.status(400).json({ error: err.message || 'Image upload failed.' });
      }
      const files = collectUploadedFiles(req);
      const check = validateMagicBytes(files, { allowPdf: false });
      if (!check.valid) {
        return res.status(400).json({ error: check.error });
      }
      next();
    });
  };
}

export function withValidatedDocuments(multerMiddleware) {
  return (req, res, next) => {
    multerMiddleware(req, res, (err) => {
      if (err) {
        return res.status(400).json({ error: err.message || 'Document upload failed.' });
      }
      const files = collectUploadedFiles(req);
      const check = validateMagicBytes(files, { allowPdf: true });
      if (!check.valid) {
        return res.status(400).json({ error: check.error });
      }
      next();
    });
  };
}
