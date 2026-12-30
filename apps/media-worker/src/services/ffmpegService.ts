import { execFile } from 'child_process';
import { createWriteStream } from 'fs';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import type { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { promisify } from 'util';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { logger, s3, S3_BUCKET } from '../config';

const execFileAsync = promisify(execFile);

export async function isFfmpegAvailable(): Promise<boolean> {
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

async function probeDurationSeconds(filePath: string): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
      { timeout: 15_000 }
    );
    const parsed = parseFloat(stdout.trim());
    if (Number.isFinite(parsed) && parsed > 0) return Math.max(1, Math.round(parsed));
    return null;
  } catch {
    return null;
  }
}

async function downloadFromS3(key: string, destPath: string): Promise<void> {
  const res = await s3.send(new GetObjectCommand({ Bucket: S3_BUCKET, Key: key }));
  if (!res.Body) throw new Error(`Empty S3 body for ${key}`);
  // Stream directly to disk to prevent OOM on large 30-min+ Vision videos
  await pipeline(res.Body as Readable, createWriteStream(destPath));
}

async function uploadToS3(filePath: string, key: string, contentType: string): Promise<void> {
  const body = await fs.readFile(filePath);
  await s3.send(new PutObjectCommand({ Bucket: S3_BUCKET, Key: key, Body: body, ContentType: contentType }));
}

export async function transcodeVideoToHlsAndThumb(params: {
  mediaId: string;
  s3Key: string;
}): Promise<{ thumbnailKey: string; hlsKey: string; durationSeconds: number | null }> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), `infliq-${params.mediaId}-`));
  const inputPath = path.join(tmpDir, 'input.mp4');
  const thumbPath = path.join(tmpDir, 'thumb.jpg');
  const hlsDir = path.join(tmpDir, 'hls');
  await fs.mkdir(hlsDir, { recursive: true });

  try {
    await downloadFromS3(params.s3Key, inputPath);

    const durationSeconds = await probeDurationSeconds(inputPath);
    const thumbSeek = durationSeconds !== null && durationSeconds < 2 ? '00:00:00' : '00:00:01';

    // 1. Extract JPEG thumbnail safely (handles sub-1s clips)
    await execFileAsync(
      'ffmpeg',
      ['-y', '-ss', thumbSeek, '-i', inputPath, '-vframes', '1', '-q:v', '3', thumbPath],
      { timeout: 60_000 }
    );

    // 2. Transcode to adaptive-friendly HLS playlist + 6s .ts segments
    const playlistPath = path.join(hlsDir, 'master.m3u8');
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        inputPath,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-hls_time',
        '6',
        '-hls_list_size',
        '0',
        '-f',
        'hls',
        playlistPath,
      ],
      { timeout: 15 * 60_000 }
    );

    const thumbnailKey = `processed/${params.mediaId}/thumb.jpg`;
    await uploadToS3(thumbPath, thumbnailKey, 'image/jpeg');

    const hlsFiles = await fs.readdir(hlsDir);
    for (const file of hlsFiles) {
      const contentType = file.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t';
      await uploadToS3(path.join(hlsDir, file), `processed/${params.mediaId}/${file}`, contentType);
    }

    const hlsKey = `processed/${params.mediaId}/master.m3u8`;
    logger.info('FFmpeg HLS transcoding uploaded to S3', {
      mediaId: params.mediaId,
      segments: hlsFiles.length,
      durationSeconds,
    });
    return { thumbnailKey, hlsKey, durationSeconds };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
