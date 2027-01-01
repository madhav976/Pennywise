const isCapacitorBuild = process.env.CAPACITOR_BUILD === 'true';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  ...(isCapacitorBuild ? { output: 'export' } : {
    async headers() {
      return [{
        source: '/downloads/PennyWise.apk',
        headers: [
          { key: 'Content-Type', value: 'application/vnd.android.package-archive' },
          { key: 'Content-Disposition', value: 'attachment; filename="PennyWise.apk"' },
          { key: 'Cache-Control', value: 'no-cache, must-revalidate' },
        ],
      }];
    },
  }),
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
