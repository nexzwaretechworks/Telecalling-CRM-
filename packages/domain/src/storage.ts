import fs from 'node:fs/promises';
import path from 'node:path';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { repoRoot, type Env } from '@nexzware/config';

/** Private storage. Files are only served by the API after a permission check or through an expiring signed link. */
export interface Storage { readonly name: string; put(key: string, data: Buffer, mime: string): Promise<void>; get(key: string): Promise<Buffer>; remove(key: string): Promise<void> }

class LocalStorage implements Storage {
  readonly name = 'local';
  constructor(private readonly root: string) {}
  private file(key: string) {
    const p = path.resolve(this.root, key);
    if (!p.startsWith(path.resolve(this.root) + path.sep)) throw new Error('Invalid storage key');
    return p;
  }
  async put(key: string, data: Buffer) { const p = this.file(key); await fs.mkdir(path.dirname(p), { recursive: true }); await fs.writeFile(p, data, { mode: 0o600 }); }
  get(key: string) { return fs.readFile(this.file(key)); }
  async remove(key: string) { await fs.rm(this.file(key), { force: true }); }
}
class S3Storage implements Storage {
  readonly name = 's3';
  private readonly client: S3Client;
  constructor(private readonly bucket: string, region: string, endpoint?: string) { this.client = new S3Client({ region, endpoint, forcePathStyle: Boolean(endpoint) }); }
  async put(Key: string, Body: Buffer, ContentType: string) { await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key, Body, ContentType, ServerSideEncryption: 'AES256' })); }
  async get(Key: string) { const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key })); return Buffer.from(await r.Body!.transformToByteArray()); }
  async remove(Key: string) { await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key })); }
}
export function createStorage(e: Env): Storage {
  return e.STORAGE_PROVIDER === 's3' ? new S3Storage(e.AWS_S3_BUCKET!, e.AWS_REGION!, e.AWS_S3_ENDPOINT) : new LocalStorage(path.resolve(repoRoot(), e.STORAGE_LOCAL_PATH));
}
