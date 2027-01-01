export const publicCertificate = '3d0ccf672574db2f0b6a9be45f430cfe4f5c8de0d54a281c51cf8d7633201e99';

export type AndroidRelease = {
  version: string;
  versionCode: number;
  size: number;
  certificate: string;
  sha256: string;
};

export function isRelease(value: Partial<AndroidRelease>): value is AndroidRelease {
  return /^\d+\.\d+\.\d+$/.test(value.version ?? '') &&
    Number.isSafeInteger(value.versionCode) && Number(value.versionCode) > 0 &&
    Number.isSafeInteger(value.size) && Number(value.size) > 0 &&
    value.certificate === publicCertificate &&
    /^[0-9a-f]{64}$/.test(value.sha256 ?? '');
}
