param([Parameter(Mandatory=$true)][string]$Output)
$random=[Random]::new(42)
$sequence=-join (1..400 | ForEach-Object {'ACGT'[$random.Next(4)]})
$traces=@()
foreach($r in 0..1){
 $seq=$sequence.ToCharArray();if($r){$seq[150]='ACGT'[('ACGT'.IndexOf($seq[150])+1)%4];$seq[180]='ACGT'[('ACGT'.IndexOf($seq[180])+2)%4]}
 $pos=@(0..399|ForEach-Object {20+$_*12+$r*2})
 $channels=@{};foreach($base in 'A','C','G','T'){$channels[$base]=[int[]]::new(4830)}
 for($i=0;$i -lt 400;$i++){
  $amplitude=1000-($i%7)*45;if($r){$amplitude*=0.78}
  for($offset=-6;$offset -le 6;$offset++){$index=$pos[$i]+$offset;$channels[[string]$seq[$i]][$index]+=[int]($amplitude*[Math]::Exp(-$offset*$offset/7.0))}
 }
 foreach($base in 'A','C','G','T'){for($i=0;$i -lt 4830;$i++){$channels[$base][$i]+=12+[int](8*(1+[Math]::Sin($i*0.14+$r)))}}
 $q=@(0..399|ForEach-Object {if($_ -lt 20 -or $_ -gt 375){8+($_%12)}elseif($r -and $_ -ge 145 -and $_ -le 185){15+($_%12)}else{32+($_%8)}})
 $traces+=@{name=@('Synthetic reference','Synthetic variant')[$r];sequence=(-join $seq);ploc=$pos;qv=$q;channels=$channels}
}
@{format='peak-tracer-review-v1';traces=$traces}|ConvertTo-Json -Depth 8 -Compress|Set-Content -LiteralPath $Output -Encoding UTF8
