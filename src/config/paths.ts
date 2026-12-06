import { mkdirSync } from 'fs';

export const DB_PATH = process.env.DB_PATH || './betting.sqlite';
export const EXPORT_DIR = process.env.EXPORT_DIR || './data/exports';
export const BACKUP_DIR = process.env.BACKUP_DIR || './data/backups';
export const IMAGE_DIR = process.env.IMAGE_DIR || './data/images';
// Static assets bundled in Docker image (default-avatar, nodata, etc.)
// Falls back to IMAGE_DIR when not on Fly.io
export const STATIC_IMAGE_DIR = process.env.STATIC_IMAGE_DIR || IMAGE_DIR;

mkdirSync(EXPORT_DIR, { recursive: true });
mkdirSync(BACKUP_DIR, { recursive: true });
mkdirSync(IMAGE_DIR, { recursive: true });
