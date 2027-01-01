import {homedir} from 'node:os';
import {isAbsolute,join,resolve} from 'node:path';
import {existsSync,lstatSync} from 'node:fs';

// XDG_STATE_HOME remains compatible with existing macOS/Linux installs. New
// Windows installs use per-user LocalAppData; no administrator privilege.
export function userStateDir(env=process.env,platform=process.platform,home=homedir()){
 const absolute=value=>typeof value==='string'&&value.length>0&&isAbsolute(value);
 if(absolute(env.XDG_STATE_HOME))return join(env.XDG_STATE_HOME,'zametno');
 if(platform==='win32')return join(absolute(env.LOCALAPPDATA)?env.LOCALAPPDATA:join(home,'AppData','Local'),'Zametno','state');
 return join(home,'.local','state','zametno');
}
export function reportsDirectory(root,env=process.env){
 if(env.ZAMETNO_REPORTS_DIR)return resolve(env.ZAMETNO_REPORTS_DIR);
 // Retain an existing source checkout's reports without migrating or deleting
 // them. A distributed, checksummed app has no reports/ and stays immutable.
 const legacy=join(root,'reports');
 if(existsSync(legacy)&&lstatSync(legacy).isDirectory())return legacy;
 return join(env.ZAMETNO_SESSION_DIR?resolve(env.ZAMETNO_SESSION_DIR):userStateDir(env),'reports');
}
