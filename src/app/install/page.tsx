import Link from 'next/link';
import { ArrowUpRight, Download, ShieldCheck, Sparkles } from 'lucide-react';
import { SiteFrame, repo } from '@/components/site/frame';
import { isRelease } from '@/lib/android-release';
import release from '../../../distribution/release.json';
import './install.css';

export const metadata = { title: 'Install PennyWise for Android' };

const steps = [
  ['Download the APK', 'Open this page on your Android phone and tap Download APK.'],
  ['Open the file', 'Tap the download notification. If Android asks, allow this browser to install apps from this source.'],
  ['Install and sign in', 'Choose Install or Update. Turn off the browser’s install permission afterwards. Use your PennyWise account to sync your records.'],
];

export default function InstallPage() {
  if (!isRelease(release)) throw new Error('Missing or invalid signed release metadata');
  const file = `PennyWise-v${release.version}.apk`;
  return <SiteFrame>
    <section className="pw-install pw-wrap">
      <div>
        <div className="pw-label"><span className="pw-appmark"><Sparkles size={24}/></span> Latest release</div>
        <h1>PennyWise<br/>for Android</h1>
        <p>v{release.version} &nbsp; · &nbsp; {(release.size / 1e6).toFixed(1)} MB &nbsp; · &nbsp; Android 7.0+</p>
        <div className="pw-links">
          <a href={`/downloads/PennyWise.apk?v=${release.version}`} download={file} className="pw-button">Download APK <Download size={19}/></a>
          <a href={repo + '/releases/tag/v' + release.version} className="pw-button pw-outline">GitHub <ArrowUpRight size={17}/></a>
        </div>
        <details>
          <summary><ShieldCheck size={19}/> Verify your download</summary>
          <p>Compare the SHA-256 hash of your file with the value below before installing.</p>
          APK SHA-256<code>{release.sha256}</code>
          Signing certificate SHA-256<code>{release.certificate}</code>
        </details>
        <p>On a computer or iPhone? <Link href="/login">Use the web app</Link></p>
      </div>
      <div className="pw-instructions">
        <h2>How to install</h2>
        <ol>{steps.map(([title, text], i) => <li key={title}>
          <span>{i + 1}</span><div><h3>{title}</h3><p>{text}</p></div>
        </li>)}</ol>
        <aside><strong>Switching from a private test build?</strong> The public app has a different signing key. Check that your latest records appear on the web before removing the test app. Unsynced data may be lost.</aside>
      </div>
    </section>
  </SiteFrame>;
}
