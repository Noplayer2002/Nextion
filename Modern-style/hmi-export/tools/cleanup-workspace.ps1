# Manual cleanup only. The agent did not execute deletions: automatic approval
# review rejected the original commands. Review analysis/cleanup-plan.json first.
[CmdletBinding(SupportsShouldProcess=$true,ConfirmImpact='Medium')]
param()
$ErrorActionPreference='Stop'
$workspaceRoot=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path.TrimEnd('\')
$workspacePrefix=$workspaceRoot+'\'
$projectRoot=Join-Path $workspaceRoot 'may-ra-dong-ui'
$planPath=Join-Path $projectRoot 'analysis/cleanup-plan.json'
$plan=Get-Content -LiteralPath $planPath -Raw | ConvertFrom-Json
if($plan.root -ne $workspaceRoot){throw 'The cleanup plan belongs to another workspace. Regenerate/review it before deleting files.'}
$protectedPaths=@($plan.protected | ForEach-Object {[IO.Path]::GetFullPath((Join-Path $workspaceRoot $_))})
$protectedBefore=@()
foreach($entry in $plan.protectedHashes){
 $protectedPath=[IO.Path]::GetFullPath((Join-Path $workspaceRoot $entry.relative))
 $currentHash=(Get-FileHash -LiteralPath $protectedPath -Algorithm SHA256).Hash
 if($currentHash -ne $entry.sha256){throw "Protected HMI changed; review the plan: $protectedPath"}
 $protectedBefore += [PSCustomObject]@{path=$protectedPath;sha256=$currentHash}
}
$validated=@();$alreadyAbsent=@()
# Validate the complete list before performing any deletion. Only ordinary files
# are allowed. This script never recursively deletes directories.
foreach($entry in $plan.targets){
 $targetPath=[IO.Path]::GetFullPath((Join-Path $workspaceRoot $entry.relative))
 if(-not $targetPath.StartsWith($workspacePrefix,[StringComparison]::OrdinalIgnoreCase)){throw "Outside workspace: $targetPath"}
 if($protectedPaths -contains $targetPath){throw "Protected HMI selected: $targetPath"}
 if(-not (Test-Path -LiteralPath $targetPath)){$alreadyAbsent += $entry.relative;continue}
 $resolvedPath=(Resolve-Path -LiteralPath $targetPath).Path
 if(-not $resolvedPath.StartsWith($workspacePrefix,[StringComparison]::OrdinalIgnoreCase)){throw "Resolved outside workspace: $resolvedPath"}
 $item=Get-Item -LiteralPath $resolvedPath -Force
 if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw "Not an ordinary file: $resolvedPath"}
 $ancestor=$item.Directory
 while($ancestor -and $ancestor.FullName.StartsWith($workspacePrefix,[StringComparison]::OrdinalIgnoreCase)){
  if($ancestor.Attributes -band [IO.FileAttributes]::ReparsePoint){throw "Reparse-point ancestor: $($ancestor.FullName)"}
  $ancestor=$ancestor.Parent
 }
 if($item.Length -ne $entry.bytes){throw "File changed since inventory; review it first: $resolvedPath"}
 $validated += [PSCustomObject]@{path=$resolvedPath;relative=$entry.relative;bytes=$entry.bytes;reason=$entry.reason}
}
$deleted=@();$failed=@()
foreach($entry in $validated){
 if($PSCmdlet.ShouldProcess($entry.path,$entry.reason)){
  try{Remove-Item -LiteralPath $entry.path -Force -ErrorAction Stop;$deleted += $entry}
  catch{$failed += [PSCustomObject]@{relative=$entry.relative;reason=$_.Exception.Message}}
 }
}
foreach($entry in $protectedBefore){
 if((Get-FileHash -LiteralPath $entry.path -Algorithm SHA256).Hash -ne $entry.sha256){throw "Protected HMI changed: $($entry.path)"}
}
if(-not $WhatIfPreference){
 $report=[PSCustomObject]@{date=(Get-Date -Format 'yyyy-MM-dd');status=if($failed.Count){'partial'}elseif($deleted.Count+$alreadyAbsent.Count -eq $plan.targets.Count){'complete'}else{'not_all_selected'};deletedFiles=$deleted.Count;deletedBytes=($deleted | Measure-Object bytes -Sum).Sum;deleted=@($deleted | Select-Object relative,bytes,reason);alreadyAbsent=$alreadyAbsent;failed=$failed;protectedHmiUnchanged=$true}
 $report | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $projectRoot 'analysis/cleanup-report.json') -Encoding utf8
}
[PSCustomObject]@{whatIf=[bool]$WhatIfPreference;selected=$validated.Count;deleted=$deleted.Count;alreadyAbsent=$alreadyAbsent.Count;failed=$failed.Count}
