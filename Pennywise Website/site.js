'use strict';
const release = window.pennywiseRelease;
const byId = id => document.getElementById(id);
if (release && /^\d+\.\d+\.\d+$/.test(release.version)
    && [release.sha256,release.certificate].every(value => /^[a-f0-9]{64}$/i.test(value))) {
  const file = 'PennyWise-v' + release.version + '.apk';
  byId('download').href = 'downloads/' + file;
  byId('download').download = file;
  byId('github').href += '/tag/v' + release.version;
  byId('download').hidden = byId('checks').hidden = false;
  byId('status').textContent = 'PennyWise ' + release.version;
  byId('note').textContent = 'Android 7.0 or later. Compare the checksum before installing.';
  byId('hash').textContent = release.sha256;
  byId('cert').textContent = release.certificate;
}
