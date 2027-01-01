import NativeEntry from '@/components/site/native-entry';
import { Landing } from '@/components/site/landing';

export const metadata = { title: 'PennyWise — Personal finance for Android and web' };

export default function HomePage() {
  return process.env.CAPACITOR_BUILD === 'true' ? <NativeEntry /> : <Landing />;
}
