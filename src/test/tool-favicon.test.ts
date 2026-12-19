import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { scenes } from '@/data/scenes';
import { GLOBAL_PUBLIC_TOOLS } from '@/lib/public-tools';
import { CACHED_TOOL_FAVICON_HOSTS, getToolFaviconSrc } from '@/lib/tool-favicon';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const DDG_PLACEHOLDER_SHA12 = '4572d525a087';

describe('tool favicon cache', () => {
  it('resolves cached hostnames and URL prefixes to same-origin paths', () => {
    expect(getToolFaviconSrc('https://scanpy.scverse.org/en/stable/')).toBe(
      '/images/tool-favicons/scanpy.scverse.org.svg',
    );
    expect(getToolFaviconSrc('https://mole.fit/?atp=libereal')).toBe(
      '/images/tool-favicons/mole.fit.png',
    );
    expect(getToolFaviconSrc('https://github.com/jwohlwend/boltz')).toBe(
      '/images/tool-favicons/boltz.svg',
    );
    expect(getToolFaviconSrc('https://www.ebi.ac.uk/pride/')).toBe(
      '/images/tool-favicons/ebi-pride.svg',
    );
    expect(getToolFaviconSrc('/scenes/elisa#elisa-calculator')).toBe(
      '/images/tool-favicons/elisa-calculator.svg',
    );
    expect(getToolFaviconSrc('/scenes/elisa')).toBeNull();
  });

  it('prefers explicit local iconUrl over hostname lookup', () => {
    expect(
      getToolFaviconSrc('https://example.com/', '/images/tool-favicons/custom.png'),
    ).toBe('/images/tool-favicons/custom.png');
  });

  it('does not return third-party favicon URLs or unconfigured relative paths', () => {
    expect(
      getToolFaviconSrc(
        'https://unknown-tool.example/',
        'https://www.google.com/s2/favicons?sz=64&domain=unknown-tool.example',
      ),
    ).toBeNull();
    expect(getToolFaviconSrc('/support/elisa-curve-fit')).toBeNull();
  });

  it('resolves every configured tool to a genuine local PNG or safe SVG icon', () => {
    const publicDir = path.join(process.cwd(), 'public');
    const allTools = [
      ...scenes.flatMap((scene) => scene.analysisSoftware ?? []),
      ...GLOBAL_PUBLIC_TOOLS,
    ];

    expect(CACHED_TOOL_FAVICON_HOSTS.size).toBeGreaterThan(50);

    for (const tool of allTools) {
      const iconPath = getToolFaviconSrc(tool.href, tool.iconUrl);
      expect(iconPath, `missing icon mapping for ${tool.label} (${tool.href})`).toBeTruthy();

      const diskPath = path.join(publicDir, iconPath!);
      expect(fs.existsSync(diskPath), `missing icon file ${diskPath} for ${tool.label}`).toBe(true);

      const bytes = fs.readFileSync(diskPath);
      expect(bytes.length, `empty icon file ${diskPath}`).toBeGreaterThan(50);

      if (diskPath.endsWith('.png')) {
        expect(
          bytes.subarray(0, 8).equals(PNG_MAGIC),
          `non-PNG bytes masquerading as .png: ${diskPath}`,
        ).toBe(true);
        const sha12 = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 12);
        expect(sha12, `placeholder DDG icon found: ${diskPath}`).not.toBe(DDG_PLACEHOLDER_SHA12);
      } else if (diskPath.endsWith('.svg')) {
        const text = bytes.toString('utf8');
        expect(text.toLowerCase()).toContain('<svg');
        expect(text).not.toContain('@media (prefers-color-scheme: dark)');
      } else {
        throw new Error(`Unexpected icon extension: ${diskPath}`);
      }
    }
  });
});
