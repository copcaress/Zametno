// Windows mode bits in Node.js do not implement owner/group/other permissions.
// For private state use the actual NTFS DACL, not chmod's synthesized stat.mode.
// Only the exact app-owned paths are touched; no registry, recursive ACL edits,
// elevated shell or user-profile changes.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join,resolve} from 'node:path';

const exec=promisify(execFile);
const checkScript=`$ErrorActionPreference='Stop'
$stage='identity'
try {
$user=[System.Security.Principal.WindowsIdentity]::GetCurrent().User
$system=[System.Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$admins=[System.Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
$allowed=@($user.Value,$system.Value,$admins.Value)
$full=[System.Security.AccessControl.FileSystemRights]::FullControl
function Item-For([string]$path,[string]$kind) {
 $item=Get-Item -LiteralPath $path -Force
 if (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Private state may not be a reparse point' }
 if (($kind -eq 'directory') -ne $item.PSIsContainer) { throw 'Unexpected private state type' }
 return $item
}
function Check-Path([string]$path,[string]$kind) {
 $script:stage='inspect-path'
 $item=Item-For $path $kind
 $script:stage='read-acl'
 $acl=Get-Acl -LiteralPath $item.FullName
 $owner=$acl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value
 if ($owner -notin $allowed) { throw 'Private state owner is not trusted' }
 if ($kind -eq 'directory' -and -not $acl.AreAccessRulesProtected) { throw 'Private state directory is not protected from inheritance' }
 $script:stage='validate-acl'
 $userFull=$false
 foreach ($rule in $acl.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier])) {
  if ($rule.AccessControlType -eq [System.Security.AccessControl.AccessControlType]::Allow) {
   $sid=$rule.IdentityReference.Value
   if ($sid -notin $allowed) { throw 'Private state ACL allows another principal' }
   if ($sid -eq $user.Value -and (($rule.PropagationFlags -band [System.Security.AccessControl.PropagationFlags]::InheritOnly) -eq 0) -and (($rule.FileSystemRights -band $full) -eq $full)) { $userFull=$true }
  }
 }
 if (-not $userFull) { throw 'Private state does not grant current user full access' }
}
if ($env:ZAMETNO_ACL_PROTECT) {
 $stage='protect-path'
 $item=Item-For $env:ZAMETNO_ACL_PROTECT 'directory'
 $acl=Get-Acl -LiteralPath $item.FullName
 if ($acl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value -notin $allowed) { throw 'Private state owner is not trusted' }
 # Replace only the DACL on the existing descriptor, preserving ownership and auditing metadata.
 $stage='prepare-dacl'
 $sddl='D:P'+(($allowed | Select-Object -Unique | ForEach-Object { '(A;OICI;FA;;;'+$_+')' }) -join '')
 $acl.SetSecurityDescriptorSddlForm($sddl,[System.Security.AccessControl.AccessControlSections]::Access)
 $stage='write-dacl'
 Set-Acl -LiteralPath $item.FullName -AclObject $acl
 Check-Path $item.FullName 'directory'
}
# Windows PowerShell 5.1 and newer pwsh differ in enumeration of an
# empty JSON array. Protection-only calls do not need a path loop.
if ($env:ZAMETNO_ACL_ITEMS -and $env:ZAMETNO_ACL_ITEMS -ne '[]') {
 foreach ($entry in @(ConvertFrom-Json -InputObject $env:ZAMETNO_ACL_ITEMS)) {
  if (-not $entry.path -or $entry.kind -notin @('file','directory')) { throw 'Invalid private state check' }
  Check-Path $entry.path $entry.kind
 }
}
} catch {
 [Console]::Out.WriteLine('ZAMETNO_ACL_DIAGNOSTIC:'+ $stage + ':' + $_.Exception.GetType().Name)
 exit 1
}`;
const encoded=Buffer.from(checkScript,'utf16le').toString('base64');
async function windowsAcl(items,protect=''){
 if(process.platform!=='win32')return;
 const powershell=join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 try{
  await exec(powershell,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',encoded],{
   env:{...process.env,ZAMETNO_ACL_ITEMS:JSON.stringify(items.map(item=>({...item,path:resolve(item.path)}))),ZAMETNO_ACL_PROTECT:protect?resolve(protect):''},
   timeout:15000,maxBuffer:16384,windowsHide:true
  });
 }catch(error){
  const diagnostic=String(error.stdout||'').match(/ZAMETNO_ACL_DIAGNOSTIC:([a-z-]+:[A-Za-z0-9]+)\b/)?.[1];
  throw Error('Windows private state ACL is unavailable or not private; use a user-owned local NTFS directory'+(diagnostic?' ('+diagnostic+')':''));
 }
}
export const protectWindowsPrivateDirectory=path=>windowsAcl([],path);
export const assertWindowsPrivatePaths=items=>windowsAcl(items);
export const assertWindowsPrivatePath=(path,kind='file')=>windowsAcl([{path,kind}]);
