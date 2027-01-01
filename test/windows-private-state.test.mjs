import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assertWindowsPrivatePath,protectWindowsPrivateDirectory} from '../scripts/windows-private-state.mjs';

test('Windows native DACL rejects another principal, not emulated mode bits',{skip:process.platform!=='win32'?'requires actual native Windows NTFS':false},async t=>{
 const dir=await mkdtemp(join(tmpdir(),'zametno acl тест '));
 t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:200}));
 const owned=join(dir,'private');await mkdir(owned);
 await protectWindowsPrivateDirectory(owned);
 await assertWindowsPrivatePath(owned,'directory');
 const file=join(owned,'set.json');await writeFile(file,'disposable test');
 await assertWindowsPrivatePath(file);
 const icacls=join(process.env.SystemRoot||'C:\\Windows','System32','icacls.exe');
 // Only a synthetic file: grant Everyone read deliberately to demonstrate
 // that the native ACL guard fails, even though Windows stat.mode is unchanged.
 execFileSync(icacls,[file,'/grant','*S-1-1-0:(R)'],{stdio:'ignore',windowsHide:true});
 await assert.rejects(assertWindowsPrivatePath(file),/Windows private state ACL/);
 assert.equal(await readFile(file,'utf8'),'disposable test');
 execFileSync(icacls,[file,'/remove:g','*S-1-1-0'],{stdio:'ignore',windowsHide:true});
 await assertWindowsPrivatePath(file);
});
