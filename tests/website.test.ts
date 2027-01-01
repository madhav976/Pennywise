import { describe,expect,it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { updateSession } from '../src/lib/supabase/middleware';
import { isRelease } from '../src/lib/android-release';
import release from '../distribution/release.json';
import pkg from '../package.json';

describe('PennyWise distribution', () => {
  it.each(['/', '/install', '/downloads/PennyWise.apk'])('serves %s without authentication', async path => {
    const response = await updateSession(new NextRequest('https://example.com' + path));
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(response.headers.has('location')).toBe(false);
  });
  it('rejects incomplete metadata, invalid paths and the wrong signing certificate', () => {
    expect(isRelease({})).toBe(false);
    expect(isRelease({...release,version:'../bad'})).toBe(false);
    expect(isRelease({...release,certificate:'1'.repeat(64)})).toBe(false);
    expect(isRelease({...release,sha256:''})).toBe(false);
    expect(isRelease({...release,size:0})).toBe(false);
  });
  it('matches the downloadable APK to the published version and SHA-256', () => {
    expect(isRelease(release)).toBe(true);
    const bytes = readFileSync('public/downloads/PennyWise.apk');
    expect(bytes.byteLength).toBe(release.size);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(release.sha256);
    expect(release.version).toBe(pkg.version);
    const gradle = readFileSync('android/app/build.gradle','utf8').replace(/\r/g,'');
    expect(gradle).toContain('versionName "' + release.version + '"');
    expect(gradle).toContain('versionCode ' + release.versionCode + '\n');
  });
});
