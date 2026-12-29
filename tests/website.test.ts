import {describe,expect,it} from 'vitest';
import {readFileSync,existsSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {join} from 'node:path';

const root = join(process.cwd(),'Pennywise Website');
const read = (file:string)=>readFileSync(join(root,file),'utf8');
function preview(release:unknown){
  const elements = Object.fromEntries([...read('index.html').matchAll(/id="([^"]+)"/g)]
    .map(([,id])=>[id,{hidden:true,href:'',textContent:''}]));
  runInNewContext(read('site.js'),{
    window:{pennywiseRelease:release},document:{getElementById:(id:string)=>elements[id]}
  });
  return elements;
}
describe('PennyWise distribution',()=>{
  it('resolves local links, assets and anchors',()=>{
    for (const page of ['index','privacy','terms','delete-account']){
      for (const [,url] of read(page+'.html').matchAll(/(?:href|src)="([^"]+)"/g)){
        if(url.startsWith('https://')) continue;
        const [path,anchor]=url.split('#');
        const target=path || page+'.html';
        expect(existsSync(join(root,target)),url).toBe(true);
        if(anchor) expect(read(target)).toContain('id="'+anchor+'"');
      }
    }
  });
  it('hides unverified download paths',()=>{
    expect(read('release.js')).toContain('= null');
    expect(preview(null).download.hidden).toBe(true);
    expect(preview({version:'../bad',certificate:'1'.repeat(64),sha256:'b'.repeat(64)}).download.hidden).toBe(true);
  });
  it('links both channels to the same release and displays both digests',()=>{
    const data={version:'1.2.3',sha256:'a'.repeat(64),certificate:'b'.repeat(64)};
    const ui=preview(data);
    expect(ui.download.href).toBe('downloads/PennyWise-v1.2.3.apk');
    expect(ui.github.href).toBe('/tag/v1.2.3');
    expect(ui.hash.textContent).toBe(data.sha256);
    expect(ui.cert.textContent).toBe(data.certificate);
    expect(ui.checks.hidden).toBe(false);
  });
});
