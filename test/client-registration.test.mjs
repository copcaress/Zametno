import {test} from 'node:test';
import assert from 'node:assert/strict';
import {copyFile,mkdtemp,mkdir,readFile,writeFile,rm,symlink,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {planClient,registerClient,unregisterClient,inspectClient} from '../scripts/client-registration.mjs';
const root=resolve('.');
async function fixture(t){
  const home=await mkdtemp(join(tmpdir(),'zametno clients Ж-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  const shared=join(home,'.local','share','zametno');
  await mkdir(shared,{recursive:true});
  await symlink(root,join(shared,'runtime'),process.platform==='win32'?'junction':'dir');
  if(process.platform==='win32')await copyFile(process.execPath,join(shared,'node.exe'));else await symlink(process.execPath,join(shared,'node'),'file');
  return {home,shared};
}
const read=async p=>JSON.parse(await readFile(p,'utf8'));
async function set(p,data){await mkdir(dirname(p),{recursive:true});await writeFile(p,JSON.stringify(data,null,2)+'\n');}
const exists=p=>stat(p).then(()=>true).catch(e=>{if(e.code!=='ENOENT')throw e;return false});

test('plan/status are read-only; install two clients, repeat/update and independently remove only owned entries and skills',async t=>{
  const {home,shared}=await fixture(t);
  const cop={client:'copilot',home},cur={client:'cursor',home};
  const a=planClient(cop),b=planClient(cur);
  assert.equal(a.entry.command,b.entry.command);assert.equal(a.entry.args[0],join(shared,'runtime','mcp.mjs'));
  assert.equal(await exists(a.config),false);assert.equal((await inspectClient(cop)).state,'not_registered');
  await assert.rejects(registerClient(cop),/No changes made/);assert.equal(await exists(a.config),false);
  const unrelated={mcpServers:{other:{type:'stdio',command:'other',args:[]}},custom:{preserve:true}};
  await set(a.config,unrelated);await set(b.config,unrelated);
  await mkdir(join(a.skillsDirectory,'my-own'),{recursive:true});await writeFile(join(a.skillsDirectory,'my-own','SKILL.md'),'own');
  for(const opts of [cop,cur]){
    const result=await registerClient({...opts,apply:true});assert.equal(result.state,'registered');assert.equal(result.connected,null);
    assert.equal((await inspectClient(opts)).state,'registered');
    const after=await read(planClient(opts).config);assert.deepEqual(after.mcpServers.other,unrelated.mcpServers.other);assert.deepEqual(after.custom,unrelated.custom);
    const state=await read(join(shared,'client-registrations',opts.client+'.json'));assert.ok(state.skills.length>0);
    for(const skill of state.skills)assert.equal(await exists(join(planClient(opts).skillsDirectory,skill.name,'SKILL.md')),true);
    const baseline=await readFile(planClient(opts).config,'utf8');await registerClient({...opts,apply:true});assert.equal(await readFile(planClient(opts).config,'utf8'),baseline);
  }
  await unregisterClient({...cop,apply:true});assert.deepEqual(await read(a.config),unrelated);assert.equal(await readFile(join(a.skillsDirectory,'my-own','SKILL.md'),'utf8'),'own');
  assert.equal((await inspectClient(cur)).state,'registered');assert.equal(await exists(join(shared,'runtime','mcp.mjs')),true);
  await unregisterClient({...cur,apply:true});assert.deepEqual(await read(b.config),unrelated);
  assert.equal((await inspectClient(cur)).state,'not_registered');
});

test('ownership collision, modified skill, non-JSON and symbolic config fail without overwriting',async t=>{
  const {home}=await fixture(t);const opts={client:'cursor',home,apply:true};const plan=planClient(opts);
  // Even an identical manually configured MCP entry is not ours.
  const existing={mcpServers:{zametno:plan.entry}};await set(plan.config,existing);
  await assert.rejects(registerClient(opts),/not owned/);await assert.rejects(unregisterClient(opts),/not owned/);assert.deepEqual(await read(plan.config),existing);
  await writeFile(plan.config,'{ /* user comment */ }');await assert.rejects(registerClient(opts),/strict JSON/);assert.equal(await readFile(plan.config,'utf8'),'{ /* user comment */ }');
  await rm(plan.config);const foreign=join(home,'foreign.json');await set(foreign,{});if(process.platform!=='win32'){await symlink(foreign,plan.config);
  await assert.rejects(registerClient(opts),/symbolic link/);assert.deepEqual(await read(foreign),{});await rm(plan.config);}
  await registerClient(opts);const state=await read(join(home,'.local/share/zametno/client-registrations/cursor.json'));
  const skill=join(plan.skillsDirectory,state.skills[0].name,'SKILL.md');await writeFile(skill,'manual custom instruction');
  assert.equal((await inspectClient(opts)).state,'changed');await assert.rejects(unregisterClient(opts),/not owned/);assert.equal(await readFile(skill,'utf8'),'manual custom instruction');assert.deepEqual((await read(plan.config)).mcpServers.zametno,plan.entry);
});

test('Claude native CLI arguments are scoped and exact, preserve siblings, no real profile touched',async t=>{
  if(process.platform==='win32'){t.skip('Mock executable uses POSIX shebang; test native client on Windows separately');return;}
  const {home,shared}=await fixture(t);const cli=join(home,'fake claude Ж');
  const source=`#!${process.execPath}\nimport fs from 'node:fs'; import path from 'node:path';\nconst args=process.argv.slice(2), config=path.join(process.env.HOME,'.claude.json');\nlet data=fs.existsSync(config)?JSON.parse(fs.readFileSync(config)):{};data.mcpServers??={};\nif(args[1]==='add'){if(args.slice(0,8).join('|')!=='mcp|add|--transport|stdio|--scope|user|zametno|--')process.exit(2);data.mcpServers.zametno={type:'stdio',command:args[8],args:args.slice(9),env:{}};}\nelse if(args.join('|')==='mcp|remove|--scope|user|zametno'){delete data.mcpServers.zametno;}else process.exit(3);\nfs.writeFileSync(config,JSON.stringify(data));\n`;
  await writeFile(cli,source,{mode:0o700});
  const options={home,client:'claude',claudeCli:cli,apply:true};const p=planClient(options);const original={projects:{example:{setting:true}},mcpServers:{other:{command:'other'}}};await set(p.config,original);
  await registerClient(options);assert.equal((await inspectClient(options)).state,'registered');assert.equal((await read(p.config)).mcpServers.zametno.command,join(shared,'node'));
  await registerClient(options);await unregisterClient(options);assert.deepEqual(await read(p.config),original);
  await assert.rejects(registerClient({...options,claudeCli:join(home,'nonexistent-cli')}),/not found/);assert.equal((await inspectClient(options)).state,'not_registered');
});

test('CLI executes through stable runtime alias, does not alter settings without --apply',async t=>{
  const {home,shared}=await fixture(t);const script=join(shared,'runtime','scripts','client-registration.mjs');
  const run=(...args)=>spawnSync(process.execPath,[script,...args,'--client','cursor','--home',home],{encoding:'utf8'});
  const plan=run('plan');assert.equal(plan.status,0,plan.stderr);assert.equal(JSON.parse(plan.stdout).applyRequired,true);
  const fail=run('install');assert.equal(fail.status,1);assert.match(fail.stderr,/No changes made/);
  const install=run('install','--apply');assert.equal(install.status,0,install.stderr);assert.equal(JSON.parse(install.stdout).state,'registered');
  const uninstall=run('uninstall','--apply');assert.equal(uninstall.status,0,uninstall.stderr);assert.equal(JSON.parse(uninstall.stdout).runtimeRemoved,false);
});
