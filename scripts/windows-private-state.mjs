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
 $literal=[System.IO.Path]::GetFullPath($path)
 $attributes=[System.IO.File]::GetAttributes($literal)
 if (($attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Private state may not be a reparse point' }
 $isDirectory=($attributes -band [System.IO.FileAttributes]::Directory) -ne 0
 if (($kind -eq 'directory') -ne $isDirectory) { throw 'Unexpected private state type' }
 return $literal
}
function Check-Path([string]$path,[string]$kind) {
 $script:stage='inspect-path'
 $item=Item-For $path $kind
 $script:stage='read-acl'
 if ($kind -eq 'directory') { $acl=[System.IO.Directory]::GetAccessControl($item) }
 else { $acl=[System.IO.File]::GetAccessControl($item) }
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
 $acl=[System.IO.Directory]::GetAccessControl($item)
 if ($acl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value -notin $allowed) { throw 'Private state owner is not trusted' }
 # Replace only the DACL on the existing descriptor, preserving ownership and auditing metadata.
 $stage='prepare-dacl'
 $sddl='D:P'
 foreach ($principal in $allowed) { $sddl+='(A;OICI;FA;;;'+$principal+')' }
 $acl.SetSecurityDescriptorSddlForm($sddl,[System.Security.AccessControl.AccessControlSections]::Access)
 $stage='write-dacl'
 [System.IO.Directory]::SetAccessControl($item,$acl)
 Check-Path $item 'directory'
}
# No module loading or PowerShell cmdlets: the wrapper uses Windows PowerShell
# on .NET Framework, even when inherited PSModulePath belongs to PowerShell 7.
if ($env:ZAMETNO_ACL_ITEMS) {
 foreach ($entry in $env:ZAMETNO_ACL_ITEMS.Split(';')) {
  $parts=$entry.Split(':')
  if ($parts.Length -ne 2 -or $parts[0] -notin @('file','directory')) { throw 'Invalid private state check' }
  $literal=[System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($parts[1]))
  Check-Path $literal $parts[0]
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
   env:{...process.env,ZAMETNO_ACL_ITEMS:items.map(item=>item.kind+':'+Buffer.from(resolve(item.path),'utf8').toString('base64')).join(';'),ZAMETNO_ACL_PROTECT:protect?resolve(protect):''},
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
