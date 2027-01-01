import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
export const {version}=JSON.parse(readFileSync(new URL('./package.json',import.meta.url)));
export const instance=createHash('sha256').update(import.meta.url+version).digest('hex').slice(0,20);
if(import.meta.main)console.log(instance);
