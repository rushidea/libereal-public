import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getSceneWorkbenchLinks } from '@/data/knowledge-cross-links';
import { PROTOCOL_CATEGORY_ORDER } from '@/data/protocol-taxonomy';
import { researchTrendTopics } from '@/data/research-trends-navigation';
import { scenes } from '@/data/scenes';
import {
  UNIQUE_RESEARCH_TREND_STEMS,
  getProtocolCategoryLivePhotoArtwork,
  getResearchTrendArtwork,
  getSceneLivePhotoArtwork,
  resolveProtocolCardMediaList,
} from '@/lib/topic-card-media';

const PUBLIC_ROOT = path.resolve(process.cwd(), 'public');

function stripQuery(publicUrl: string): string {
  return publicUrl.split('?')[0].replace(/^\/+/, '');
}

function readWebpAnimMeta(publicUrl: string) {
  const fullPath = path.join(PUBLIC_ROOT, stripQuery(publicUrl));
  expect(fs.existsSync(fullPath), `Missing asset: ${fullPath}`).toBe(true);
  const data = fs.readFileSync(fullPath);
  expect(data.subarray(0, 4).toString('ascii'), `Invalid RIFF header: ${publicUrl}`).toBe('RIFF');
  expect(data.subarray(8, 12).toString('ascii'), `Invalid WEBP header: ${publicUrl}`).toBe('WEBP');
  let pos = 12;
  let frames = 0;
  let totalMs = 0;
  let hasXmp = false;
  while (pos + 8 <= data.length) {
    const fourcc = data.subarray(pos, pos + 4).toString('ascii');
    const size = data.readUInt32LE(pos + 4);
    if (fourcc === 'ANMF' && pos + 8 + 16 <= data.length) {
      frames += 1;
      totalMs += data.readUIntLE(pos + 8 + 12, 3);
    } else if (fourcc === 'XMP ') {
      hasXmp = true;
    }
    pos += 8 + size + (size & 1);
  }
  return { frames, totalMs, bytes: data.length, hasXmp };
}

describe('topic-card-media registry and live-photo assets', () => {
  it('maps all 48 published research trends 1-to-1 to unique static and animated WebP assets', () => {
    expect(researchTrendTopics.length).toBe(48);
    expect(UNIQUE_RESEARCH_TREND_STEMS.length).toBe(48);
    const seenLive = new Set<string>();
    for (const topic of researchTrendTopics) {
      const artwork = getResearchTrendArtwork(topic.id);
      expect(artwork, `Missing artwork mapping for ${topic.id}`).toBeDefined();
      expect(seenLive.has(artwork!.liveWebp), `Shared trend liveWebp ${artwork!.liveWebp} for ${topic.id}`).toBe(false);
      seenLive.add(artwork!.liveWebp);
      expect(fs.existsSync(path.join(PUBLIC_ROOT, artwork!.webp.replace(/^\/+/, '')))).toBe(true);
      expect(fs.existsSync(path.join(PUBLIC_ROOT, artwork!.avif.replace(/^\/+/, '')))).toBe(true);
    }
    for (const stem of UNIQUE_RESEARCH_TREND_STEMS) {
      const meta = readWebpAnimMeta(`/images/live-photo/trends/${stem}.webp`);
      expect(meta.frames, `Expected animated WebP frames for trend ${stem}`).toBeGreaterThanOrEqual(24);
      expect(meta.hasXmp, `Expected XMP copyright chunk for trend ${stem}`).toBe(true);
    }
  });

  it('maps all 16 protocol categories to existing static and animated WebP assets', () => {
    expect(PROTOCOL_CATEGORY_ORDER.length).toBe(16);
    for (const category of PROTOCOL_CATEGORY_ORDER) {
      const media = getProtocolCategoryLivePhotoArtwork(category);
      expect(media, `Missing media for protocol category ${category}`).toBeDefined();
      expect(fs.existsSync(path.join(PUBLIC_ROOT, media!.staticSrc.replace(/^\/+/, '')))).toBe(true);
      const meta = readWebpAnimMeta(media!.liveSrc!);
      expect(meta.frames, `Expected animated WebP frames for protocol ${category}`).toBeGreaterThanOrEqual(24);
    }
  });

  it('maps all 20 scenes to existing static and animated WebP assets', () => {
    expect(scenes.length).toBe(20);
    for (const scene of scenes) {
      const media = getSceneLivePhotoArtwork(scene.slug);
      expect(fs.existsSync(path.join(PUBLIC_ROOT, media.staticSrc.replace(/^\/+/, '')))).toBe(true);
      const meta = readWebpAnimMeta(media.liveSrc!);
      expect(meta.frames, `Expected animated WebP frames for scene ${scene.slug}`).toBeGreaterThanOrEqual(24);
    }
  });

  it('assigns non-blank, zero-duplicate liveSrc entries within each scene protocol list', () => {
    let totalCards = 0;
    for (const scene of scenes) {
      const { protocols } = getSceneWorkbenchLinks(scene.slug);
      const resolved = resolveProtocolCardMediaList(protocols);
      expect(resolved.length, `Length mismatch in scene ${scene.slug}`).toBe(protocols.length);
      const seen = new Set<string>();
      for (let i = 0; i < resolved.length; i += 1) {
        const item = resolved[i];
        const protocol = protocols[i];
        totalCards += 1;
        expect(item, `Blank media for protocol ${protocol.id} in scene ${scene.slug}`).toBeDefined();
        expect(item?.liveSrc, `Missing liveSrc for protocol ${protocol.id} in scene ${scene.slug}`).toBeTruthy();
        expect(seen.has(item!.liveSrc!), `Duplicate liveSrc ${item!.liveSrc} in scene ${scene.slug}`).toBe(false);
        seen.add(item!.liveSrc!);
        expect(fs.existsSync(path.join(PUBLIC_ROOT, stripQuery(item!.staticSrc)))).toBe(true);
        expect(fs.existsSync(path.join(PUBLIC_ROOT, stripQuery(item!.liveSrc!)))).toBe(true);
      }
    }
    expect(totalCards).toBeGreaterThan(0);
  });
});
