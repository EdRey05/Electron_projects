param([switch]$AttachExisting)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$export = 'C:\TestExport'
$result = @{status='failed';error=$null;checks=@();completedAt=$null}
function Send-Cdp([string]$Method, $Parameters) {
    $script:messageId++
    $id = $script:messageId
    $json = @{id=$id;method=$Method;params=$Parameters} | ConvertTo-Json -Depth 30 -Compress
    $bytes = [Text.Encoding]::UTF8.GetBytes($json)
    $segment = [ArraySegment[byte]]::new($bytes)
    $script:socket.SendAsync($segment,[Net.WebSockets.WebSocketMessageType]::Text,$true,[Threading.CancellationToken]::None).GetAwaiter().GetResult() | Out-Null
    $timeout = [Threading.CancellationTokenSource]::new(30000)
    try {
        do {
            $stream = [IO.MemoryStream]::new()
            do {
                $buffer = [byte[]]::new(65536)
                $received = $script:socket.ReceiveAsync([ArraySegment[byte]]::new($buffer),$timeout.Token).GetAwaiter().GetResult()
                $stream.Write($buffer,0,$received.Count)
            } while (!$received.EndOfMessage)
            $reply = [Text.Encoding]::UTF8.GetString($stream.ToArray()) | ConvertFrom-Json
            $stream.Dispose()
        } while ($reply.id -ne $id)
        if ($reply.error) { throw ($reply.error | ConvertTo-Json -Compress) }
        return $reply.result
    } finally { $timeout.Dispose() }
}
function Evaluate([string]$Expression) {
    $reply = Send-Cdp 'Runtime.evaluate' @{expression=$Expression;awaitPromise=$true;returnByValue=$true}
    if ($reply.exceptionDetails) { throw ($reply.exceptionDetails | ConvertTo-Json -Depth 10 -Compress) }
    return $reply.result.value
}
try {
    if ($env:USERNAME -ne 'WDAGUtilityAccount' -or !(Test-Path 'C:\TestRunner\test-recipe.json')) { throw 'Run only in the configured test Sandbox.' }
    New-Item -ItemType Directory C:\Smoke,C:\SmokeFixtures\A,C:\SmokeFixtures\B -Force | Out-Null
    $recipe = Get-Content C:\TestRunner\test-recipe.json -Raw | ConvertFrom-Json
    $folderMode = $recipe.inputName -eq 'app.zip'
    if (!$AttachExisting) {
        if ($folderMode) {
            Add-Type -AssemblyName System.IO.Compression.FileSystem
            [IO.Compression.ZipFile]::ExtractToDirectory('C:\TestInput\app.zip','C:\Smoke')
            $executables = @(Get-ChildItem C:\Smoke -Filter *.exe | Where-Object Name -ne 'elevate.exe')
            if ($executables.Count -ne 1) { throw 'Expected exactly one application executable at ZIP root.' }
            $executable = $executables[0].FullName
            $first = Start-Process $executable -ArgumentList '--remote-debugging-port=9222' -PassThru
            $ready = $false; $until = (Get-Date).AddSeconds(150)
            do {
                Start-Sleep -Seconds 2
                try { $ready = [bool](Invoke-RestMethod http://127.0.0.1:9222/json/list -TimeoutSec 2) } catch {}
            } while (!$ready -and (Get-Date) -lt $until)
            if (!$ready -or !(Test-Path C:\Smoke\data)) { throw 'Folder app did not initialize portable data.' }
            'retained across relocation' | Set-Content C:\Smoke\data\portability-marker.txt
            & taskkill.exe /PID $first.Id /T /F | Out-Null
            Start-Sleep -Seconds 3
            Move-Item C:\Smoke 'C:\Relocated app with spaces'
            $executable = Join-Path 'C:\Relocated app with spaces' $executables[0].Name
            if ((Get-Content 'C:\Relocated app with spaces\data\portability-marker.txt') -ne 'retained across relocation') { throw 'Portable data lost during relocation.' }
            $result.checks += 'folder-first-launch-and-relocation'
        } else { Copy-Item C:\TestInput\app.exe C:\Smoke\app.exe; $executable='C:\Smoke\app.exe' }
    } else { $executable='C:\Smoke\app.exe' }
    $result.artifact = $recipe.artifact
    $result.sha256 = (Get-FileHash (Join-Path C:\TestInput $recipe.inputName) -Algorithm SHA256).Hash
    $result.hostTools = @{nodeAvailable=[bool](Get-Command node.exe -ErrorAction SilentlyContinue);pythonAvailable=[bool](Get-Command python.exe -ErrorAction SilentlyContinue)}
    $launchStart = Get-Date
    if (!$AttachExisting) {
        Start-Process $executable -ArgumentList '--remote-debugging-port=9222','--remote-debugging-address=127.0.0.1' -RedirectStandardError C:\TestExport\app-stderr.log -RedirectStandardOutput C:\TestExport\app-stdout.log | Out-Null
    }
    $launchTimeout = if ($recipe.app -in @('003_Gene_Synthesis_Hub','004_Peak_Tracer','005_KM_Plotter')) {480} else {150}
    $deadline = (Get-Date).AddSeconds($launchTimeout)
    $target = $null
    do {
        Start-Sleep -Seconds 2
        try { $targets = Invoke-RestMethod http://127.0.0.1:9222/json/list -TimeoutSec 3; $target = @($targets | Where-Object { $_.type -eq 'page' -and $_.url -notlike 'devtools:*' }) | Select-Object -First 1 } catch { }
    } while (!$target -and (Get-Date) -lt $deadline)
    if (!$target) { throw "Packaged app did not expose its renderer within $launchTimeout seconds." }
    $result.rendererWaitSeconds = [math]::Round(((Get-Date)-$launchStart).TotalSeconds,1)
    $result.attachedToExistingLaunch = [bool]$AttachExisting
    $script:socket = [Net.WebSockets.ClientWebSocket]::new()
    $script:messageId = 0
    $script:socket.ConnectAsync([Uri]$target.webSocketDebuggerUrl,[Threading.CancellationToken]::None).GetAwaiter().GetResult()
    Start-Sleep -Seconds 3
    $dom = Evaluate '({title:document.title,text:document.body.innerText,url:location.href,apiKeys:Object.keys(window.api||{})})'
    $dom | ConvertTo-Json -Depth 8 | Set-Content C:\TestExport\renderer.json -Encoding UTF8
    if ($dom.text.Length -lt 80 -or $dom.url -notlike 'file:*' -or $dom.apiKeys.Count -lt 1) { throw 'Renderer is blank, not packaged, or preload API is unavailable.' }
    $result.checks += 'packaged-renderer-and-preload-loaded'
    if ($recipe.app -eq '007_Demo_Recorder') {
        Send-Cdp 'Emulation.setDeviceMetricsOverride' @{width=1440;height=1050;deviceScaleFactor=1;mobile=$false} | Out-Null
        $emptyShot=Send-Cdp 'Page.captureScreenshot' @{format='png'}
        [IO.File]::WriteAllBytes('C:\TestExport\empty-gallery.png',[Convert]::FromBase64String($emptyShot.data))
        $info=Evaluate 'window.api.info()'
        $expectedRoot=if($folderMode){'C:\Relocated app with spaces\recordings'}else{'C:\Smoke\recordings'}
        if($info.root -ne $expectedRoot){throw 'Recordings escaped the portable folder.'}
        $engine=Evaluate 'window.api.engine()'
        if($engine -notmatch 'ffmpeg version 9.1'){throw 'Pinned FFmpeg did not launch offline.'}
        $source=Evaluate '(async()=>{const s=await window.api.sources();return s.find(x=>x.display);})()'
        if(!$source){throw 'No desktop capture source available.'}
        Evaluate ('(async()=>{document.getElementById("name").value="Sandbox walkthrough";document.getElementById("source").value='+($source.id|ConvertTo-Json -Compress)+';document.getElementById("record").click();return true;})()')|Out-Null
        Start-Sleep -Seconds 9
        $recording=Evaluate '(async()=>{const i=await window.api.info();return {phase:i.state.phase,disabled:document.getElementById("record").disabled};})()'
        $recording | ConvertTo-Json -Depth 10 | Set-Content C:\TestExport\recording-state.json
        if($recording.phase -ne 'recording' -or !$recording.disabled){throw 'Start recording UI did not reach recording state.'}
        # Simulate capture loss without changing UAC policy or capturing a secure desktop.
        $workers=@(Get-Process ffmpeg -ErrorAction SilentlyContinue)
        if($workers.Count -ne 1){throw 'Expected exactly one active capture worker.'}
        Stop-Process -Id $workers[0].Id -Force
        Start-Sleep -Seconds 4
        $recovery=Evaluate '(async()=>{const s=(await window.api.info()).state;return {phase:s.phase,interruptions:s.interruptions,completed:s.completed,focused:document.hasFocus()};})()'
        $recovery | ConvertTo-Json | Set-Content C:\TestExport\capture-recovery.json
        if($recovery.phase -notin @('recording','recovering') -or $recovery.interruptions -lt 1 -or $recovery.completed -or $recovery.focused){throw 'Unexpected capture exit ended the session or stole focus.'}
        Start-Sleep -Seconds 3
        $result.checks+='capture-worker-loss-reacquired-without-restoring-window'
        # Stop through the real registered shortcut, not an internal process kill.
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.SendKeys]::SendWait('^+{F9}')
        Start-Sleep -Seconds 6
        $saved=Evaluate '(async()=>{const i=await window.api.info();const files=await window.api.list();return {state:i.state,files,text:document.body.innerText};})()'
        if($saved.state.phase -ne 'idle' -or $saved.files.Count -ne 1 -or $saved.files[0].bytes -lt 1000){throw 'Capture did not finalize into the gallery.'}
        $result.checks+='actual-desktop-capture-via-ui','global-shortcut-stops-and-finalizes-mp4','recordings-beside-portable-app','bundled-ffmpeg-offline'
        $preview=Evaluate '(async()=>{document.querySelector(".item").click();await new Promise(r=>setTimeout(r,1500));const v=document.getElementById("video");await v.play();await new Promise(r=>setTimeout(r,500));v.pause();return {duration:v.duration,width:v.videoWidth,height:v.videoHeight,error:v.error?.message};})()'
        if($preview.duration -le 2 -or $preview.width -lt 64 -or $preview.error){throw 'Recorded video could not be decoded and previewed.'}
        $rename=Evaluate '(async()=>{document.getElementById("rename").click();document.getElementById("newName").value="Renamed walkthrough";document.getElementById("confirmRename").click();await new Promise(r=>setTimeout(r,1000));return (await window.api.list())[0].name;})()'
        if($rename -ne 'Renamed walkthrough.mp4'){throw 'Rename dialog failed.'}
        $trim=Evaluate '(async()=>{document.getElementById("trimStart").value="0.5";document.getElementById("trimEnd").value="2.5";document.getElementById("trim").click();for(let i=0;i<80;i++){await new Promise(r=>setTimeout(r,250));if((await window.api.info()).state.phase==="idle"&&(await window.api.list()).length===2)break;}return {files:await window.api.list(),title:document.getElementById("selectedTitle").textContent};})()'
        if($trim.files.Count -ne 2){throw 'Non-destructive trim failed.'}
        $guard=Evaluate '(async()=>{let caught=0;for(const fn of [()=>window.api.preview("../escape.mp4"),()=>window.api.rename({name:"Renamed walkthrough.mp4",next:"CON"}),()=>window.api.rename({name:"Renamed walkthrough.mp4",next:"Renamed walkthrough.mp4x/invalid"})]){try{await fn();}catch(e){caught++;}}return caught;})()'
        if($guard -ne 3){throw 'Unsafe filename/path was accepted.'}
        Evaluate '(()=>{document.getElementById("search").value="Renamed";document.getElementById("search").dispatchEvent(new Event("input"));return true;})()'|Out-Null
        $result.checks+='recorded-mp4-decoded-and-played','rename-dialog-updates-gallery','trim-copy-retains-original','unsafe-paths-rejected','gallery-search-ui'
        @{info=$info;preview=$preview;capture=$saved;trim=$trim} | ConvertTo-Json -Depth 15 | Set-Content C:\TestExport\recorder-functional.json
        # Verify finalized file contents decode end to end using bundled engine.
        $tool=Join-Path (Split-Path $executable) 'resources\tools\ffmpeg.exe'
        if($folderMode){foreach($video in Get-ChildItem $info.root -Filter *.mp4){& $tool -v error -xerror -i $video.FullName -f null - 2>&1 | Out-File C:\TestExport\decode.log -Append;if($LASTEXITCODE -ne 0){throw 'Recorded output failed full decode.'}};$result.checks+='mp4-full-decode'}
        $region=Evaluate '(async()=>{const s=(await window.api.sources()).find(s=>s.display);await window.api.start({source:s.id,name:"Region test",quality:"small",cursor:false,region:{x:0,y:0,width:640,height:360}});await new Promise(r=>setTimeout(r,2500));await window.api.stop();for(let i=0;i<60;i++){await new Promise(r=>setTimeout(r,250));if((await window.api.info()).state.phase==="idle")break;}const files=await window.api.list();if(!files.some(f=>f.name==="Region test.mp4"))throw Error("Region recording missing");const v=document.getElementById("video");v.src=await window.api.preview("Region test.mp4");await new Promise((resolve,reject)=>{v.onloadedmetadata=resolve;v.onerror=reject;});return {width:v.videoWidth,height:v.videoHeight,duration:v.duration};})()'
        if($region.width -ne 640 -or $region.height -ne 360 -or $region.duration -le 1){throw 'Custom region capture failed.'}
        $region | ConvertTo-Json | Set-Content C:\TestExport\region-functional.json
        Evaluate '(()=>{document.querySelector(".item").click();return true;})()'|Out-Null
        $result.checks+='custom-region-640x360-with-cursor-disabled'
        $result.acceptanceLimits='Microphone hardware, multi-monitor DPI, window capture, copy/move native dialogs and Recycle Bin require additional acceptance. Sandbox disables microphone input.'
    }
    if ($recipe.app -eq '006_Sequence_Visualizer') {
        $compare = Evaluate '(async()=>{const sequence="ACGT".repeat(30);const qv=Array(120).fill(35);const ploc=qv.map((_,i)=>2+4*i);const channels=Object.fromEntries([..."ACGT"].map((b,k)=>[b,Array.from({length:485},(_,i)=>Math.round(60+60*Math.cos((i-4*k)*Math.PI/8)))]));const traces=["Smoke A","Smoke B"].map(name=>({name,sequence,qv,ploc,channels}));const file=new File([JSON.stringify({format:"peak-tracer-review-v1",traces})],"test.review.json");const transfer=new DataTransfer();transfer.items.add(file);const input=document.querySelector("input[type=file]");input.files=transfer.files;input.dispatchEvent(new Event("change"));for(let i=0;i<50;i++){if(document.querySelectorAll("#reference option").length===2)break;await new Promise(r=>setTimeout(r,100));}return {reads:document.querySelectorAll("#reference option").length,plots:document.querySelectorAll("canvas").length};})()'
        if ($compare.reads -ne 2 -or $compare.plots -lt 2) {throw 'Packaged visualizer failed to open and render the two-read fixture.'}
        $result.checks += 'review-file-open-and-aligned-panels'
    }
    if ($recipe.app -eq '001_FileSync') {
        $dataPath = Evaluate 'window.api.app.userDataPath()'
        $expectedData = if ($folderMode) {'C:\Relocated app with spaces\data'} else {'C:\Smoke\data'}
        if ($dataPath -ne $expectedData) { throw "FileSync data is outside portable folder: $dataPath" }
        $result.checks += 'portable-user-data-path'
        'portable build fixture' | Set-Content C:\SmokeFixtures\A\hello.txt
        $sync = Evaluate '(async()=>{const api=window.api;const before=await api.jobs.list();const req={jobId:"portable-smoke",sideA:"C:\\SmokeFixtures\\A",sideB:"C:\\SmokeFixtures\\B",direction:"a-to-b",deleteExtraneous:false};const dry=await api.engine.dryRun(req);const applied=await api.engine.apply({...req,plan:dry.plan,trash:{enabled:true,retainDays:30},preserveTimestamps:true});const history=await api.history.list(req.jobId);return {before,dry,applied,history};})()'
        $sync | ConvertTo-Json -Depth 30 | Set-Content C:\TestExport\filesync-functional.json -Encoding UTF8
        if ($sync.applied.status -ne 'ok' -or $sync.applied.filesCopied -ne 1) { throw 'FileSync fixture sync did not succeed.' }
        if ((Get-Content C:\SmokeFixtures\B\hello.txt -Raw) -ne (Get-Content C:\SmokeFixtures\A\hello.txt -Raw)) { throw 'Synced fixture content differs.' }
        $result.checks += 'sql-wasm-database-initialized','fixture-analyzed-and-copied','history-api-called'
    }
    if ($recipe.app -eq '002_Sequence_Binding_Finder') {
        Add-Type -AssemblyName System.IO.Compression,System.IO.Compression.FileSystem
        $fixture = 'C:\SmokeFixtures\binding-fixture.xlsx'
        $zip = [IO.Compression.ZipFile]::Open($fixture,[IO.Compression.ZipArchiveMode]::Create)
        $parts = @{
            '[Content_Types].xml' = '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'
            '_rels/.rels' = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
            'xl/workbook.xml' = '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sequences" sheetId="1" r:id="rId1"/></sheets></workbook>'
            'xl/_rels/workbook.xml.rels' = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'
            'xl/worksheets/sheet1.xml' = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>ID</t></is></c><c r="C1" t="inlineStr"><is><t>Sequence</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>PortableFixture</t></is></c><c r="B2" t="inlineStr"><is><t>001</t></is></c><c r="C2" t="inlineStr"><is><t>ACGTACGT</t></is></c></row></sheetData></worksheet>'
        }
        foreach ($name in $parts.Keys) { $entry=$zip.CreateEntry($name);$writer=[IO.StreamWriter]::new($entry.Open());$writer.Write($parts[$name]);$writer.Dispose() }
        $zip.Dispose()
        $bytes = [IO.File]::ReadAllBytes($fixture)
        $save = Evaluate ('window.api.writeXlsx("C:\\TestExport\\binding-saved.xlsx", [' + ($bytes -join ',') + '])')
        if (!$save -or !(Test-Path C:\TestExport\binding-saved.xlsx)) { throw 'Binding workbook write IPC failed.' }
        if ((Get-FileHash $fixture).Hash -ne (Get-FileHash C:\TestExport\binding-saved.xlsx).Hash) { throw 'Binding workbook bytes changed during save.' }
        $result.checks += 'xlsx-write-ipc-preserved-workbook'
        Evaluate '(()=>{const e=document.querySelector("textarea");Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(e,"TTTTACGTACGTGGGG");e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()' | Out-Null
        $doc = Send-Cdp 'DOM.getDocument' @{}
        $fileNode = Send-Cdp 'DOM.querySelector' @{nodeId=$doc.root.nodeId;selector='input[type=file][accept=".xlsx,.xls"]'}
        Send-Cdp 'DOM.setFileInputFiles' @{nodeId=$fileNode.nodeId;files=@($fixture)} | Out-Null
        Start-Sleep -Seconds 2
        $loaded = Evaluate 'document.body.innerText'
        if ($loaded -notmatch '1 entries loaded') { throw 'Sequence workbook fixture did not load.' }
        Evaluate '(()=>{const b=[...document.querySelectorAll("button")].find(e=>e.innerText.includes("Run analysis"));if(!b||b.disabled)throw Error("Analysis button disabled");b.click();return true;})()' | Out-Null
        Start-Sleep -Seconds 3
        $analysis = Evaluate 'document.body.innerText'
        $analysis | Set-Content C:\TestExport\sequence-functional.txt -Encoding UTF8
        if ($analysis -notmatch 'PortableFixture' -or $analysis -notmatch '100(?:\.0+)?%') { throw 'Expected perfect-match alignment result was not rendered.' }
        $result.checks += 'xlsx-fixture-loaded','perfect-match-alignment-rendered'
        $result.exportNote = 'Workbook write IPC verified byte-for-byte; native save-dialog selection still requires manual acceptance.'
    }
    if ($recipe.app -in @('003_Gene_Synthesis_Hub','004_Peak_Tracer','005_KM_Plotter')) {
        $pagePath = ([Uri]$dom.url).LocalPath
        $asarIndex = $pagePath.IndexOf('app.asar',[StringComparison]::OrdinalIgnoreCase)
        if ($asarIndex -lt 0) { throw 'Cannot locate packaged resources.' }
        $resources = $pagePath.Substring(0,$asarIndex)
        $pythonApp = Join-Path $resources 'python-app'
        $python = Join-Path $pythonApp 'runtime\python.exe'
        if (!(Test-Path -LiteralPath $python)) { throw 'Bundled full Python interpreter is missing.' }
        $imports = 'import sys,numpy,tkinter; print(sys.prefix); print(numpy.__version__); t=tkinter.Tk(); t.update(); t.destroy()'
        if ($recipe.app -eq '003_Gene_Synthesis_Hub') { $imports = 'import sys,numpy,pandas,customtkinter,Bio,docx,PIL,rapidocr,onnxruntime,win32com.client,importlib.util; assert importlib.util.find_spec(''streamlit'') is None; print(sys.prefix)' }
        if ($recipe.app -eq '004_Peak_Tracer') { $imports += '; import scipy,Bio' }
        if ($recipe.app -eq '005_KM_Plotter') { $imports += '; import pandas,openpyxl' }
        & $python -I -c $imports 2>&1 | Out-File C:\TestExport\python-runtime-test.log
        if ($LASTEXITCODE -ne 0) { throw 'Relocated packaged Python imports or Tk initialization failed.' }
        if ($recipe.app -eq '003_Gene_Synthesis_Hub') {$result.checks += 'packaged-headless-python-imports-passed'} else {$result.checks += 'packaged-python-imports-and-tk-passed'}
        if ($recipe.app -eq '003_Gene_Synthesis_Hub') {
            $crtProbe = @'
from pathlib import Path
import ctypes,json,sys,onnxruntime
root=Path(sys.executable).resolve().parent
spec=json.loads((root/'msvc-runtime-provenance.json').read_text(encoding='utf-8-sig'))
kernel=ctypes.WinDLL('kernel32',use_last_error=True)
kernel.GetModuleHandleW.argtypes=[ctypes.c_wchar_p]
kernel.GetModuleHandleW.restype=ctypes.c_void_p
kernel.GetModuleFileNameW.argtypes=[ctypes.c_void_p,ctypes.c_wchar_p,ctypes.c_uint]
for entry in spec['files']:
    handle=kernel.GetModuleHandleW(entry['file'])
    assert handle,entry['file']+' was not loaded'
    buffer=ctypes.create_unicode_buffer(32768)
    assert kernel.GetModuleFileNameW(handle,buffer,len(buffer)),entry['file']
    assert Path(buffer.value).resolve()==root/entry['file'],buffer.value
    print(buffer.value)
'@
            & $python -I -c $crtProbe 2>&1 | Out-File C:\TestExport\msvc-runtime-test.log
            if ($LASTEXITCODE -ne 0) {throw 'ONNX did not load its Microsoft runtime DLLs from the portable folder.'}
            $result.checks += 'onnx-msvc-dlls-loaded-app-locally'
            $layout = Evaluate 'window.api.getLayout()'
            $layout | ConvertTo-Json -Depth 8 | Set-Content C:\TestExport\hub-layout.json -Encoding UTF8
            foreach ($required in @('worker.py','processors','app_information.txt','default_directories.ini','Code','Templates','Databases')) {
                if (!(Test-Path -LiteralPath (Join-Path $pythonApp $required))) { throw "Hub resource missing: $required" }
            }
            if ($layout.venvPythonExe -ne $python) { throw 'Hub still points at a nonrelocatable venv.' }
            $expectedConfig = if ($folderMode) {'C:\Relocated app with spaces\data\default_directories.ini'} else {'C:\Smoke\data\default_directories.ini'}
            if ($layout.dirConfigPath -ne $expectedConfig -or !(Test-Path $expectedConfig)) { throw 'Hub directory settings are not persistent beside the executable.' }
            $result.checks += 'persistent-hub-directory-config'
            $saved = Evaluate '(async()=>{const before=await window.api.loadConfig({});const key="Primer_Log";const original=before.paths[key].raw;const value="C:\\SmokeFixtures\\synthetic-primer-log.xlsx";const write=await window.api.saveConfig({[key]:value},{});const after=await window.api.loadConfig({});const restore=await window.api.saveConfig({[key]:original},{});return {write,restore,persisted:after.paths[key].raw===value};})()'
            if (!$saved.write.ok -or !$saved.restore.ok -or !$saved.persisted) {throw 'Hub directory config save/read regression failed.'}
            $result.checks += 'hub-directory-config-save-read-and-restore'
            $catalog = Evaluate '(async()=>{const c=await window.api.loadConfig({});return c.apps.map(a=>({name:a.name,category:a.category}));})()'
            if ($catalog.Count -ne 11 -or @($catalog | Where-Object category -ne 'react_route').Count) { throw 'Expected eleven native Hub tools.' }
            @'
from pathlib import Path
from openpyxl import Workbook
from docx import Document
import zipfile
r=Path('C:/SmokeFixtures')
book=Workbook();sheet=book.active;sheet.append(['12345678','BBI-PORTABLE','GeneOne','WORK-001',1200,'pUC57','EcoRI','P1234567','5ug','202610A001']);book.save(r/'shipping.xlsx')
book=Workbook();sheet=book.active;sheet.title='input addon';sheet.append(['Work No.','Insert Sequence','Final Vector Sequence']);sheet.append(['MAP-WRAP','GGAAA','AACGTGGA']);book.save(r/'maps.xlsx')
(r/'maps').mkdir(exist_ok=True)
(r/'qc-input').mkdir(exist_ok=True);(r/'qc-output').mkdir(exist_ok=True)
doc=Document();table=doc.add_table(rows=1,cols=2);table.cell(0,0).text='BBI ID';table.cell(0,1).text='BBI-PORTABLE';doc.save(r/'report.docx')
with zipfile.ZipFile(r/'qc-input/BBI-PORTABLE QC.zip','w') as z:z.write(r/'report.docx','BBI-PORTABLE QC/BBI-PORTABLE Gene Synthesis Report.docx')
(r/'rename.txt').write_text('BBI-PORTABLE\tBBI-RENAMED\n',encoding='utf-8')
'@ | Set-Content C:\SmokeFixtures\hub_fixtures.py -Encoding UTF8
            & $python -I -X utf8 C:\SmokeFixtures\hub_fixtures.py 2>&1 | Out-File C:\TestExport\hub-fixtures.log
            if ($LASTEXITCODE -ne 0) {throw 'Could not create Hub fixtures with bundled Python.'}
            $labels = Evaluate 'window.api.runPythonJob("smoke-labels","labels",{files:["C:/SmokeFixtures/shipping.xlsx"]})'
            if (!$labels.ok -or $labels.data.records.Count -ne 1 -or $labels.data.records[0].'Gene Name' -ne 'GeneOne') { throw 'Packaged label worker failed.' }
            $maps = Evaluate 'window.api.runPythonJob("smoke-maps","qc-design-bio",{primerLog:"C:/SmokeFixtures/maps.xlsx",outputFolder:"C:/SmokeFixtures/maps",workNos:["MAP-WRAP"]})'
            if (!$maps.ok -or !(Test-Path C:\SmokeFixtures\maps\MAP-WRAP.gb)) { throw 'Packaged GenBank worker failed.' }
            if ((Get-Content C:\SmokeFixtures\maps\MAP-WRAP.gb -Raw) -notmatch 'join\(6\.\.8,1\.\.2\)') {throw 'Packaged circular insert annotation failed.'}
            $prep = Evaluate 'window.api.runPythonJob("smoke-prep","qc-file-prep",{workflow:"internal",inputFolder:"C:/SmokeFixtures/qc-input",outputFolder:"C:/SmokeFixtures/qc-output",replacementFile:"C:/SmokeFixtures/rename.txt"})'
            if (!$prep.ok -or $prep.data.files[0].name -ne 'BBI-RENAMED QC.zip') {throw 'Packaged QC document/ZIP processing failed.'}
            @{labels=$labels;maps=$maps;qcPrep=$prep} | ConvertTo-Json -Depth 15 | Set-Content C:\TestExport\hub-worker-results.json -Encoding UTF8
            $native = Evaluate '(async()=>{const names=[...document.querySelectorAll(".gsh-tool-card h3")].map(e=>e.innerText);if(names.length!==11)throw Error("Wrong catalog");document.querySelector("[aria-label=\"Open QC Digestion Design\"]").click();return names;})()'
            Start-Sleep -Seconds 1
            $nativeText = Evaluate 'document.body.innerText'
            if ($nativeText -notmatch 'Create GenBank maps') {throw 'Packaged native QC interface did not open.'}
            $result.checks += 'eleven-native-tools','headless-label-parser','headless-circular-genbank','headless-qc-docx-zip-renaming','native-qc-route','no-streamlit-runtime'
            $workers = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'python.exe' -and $_.CommandLine -like '*worker.py*' })
            if ($workers.Count) {throw 'A completed Hub worker was left running.'}
            $result.checks += 'completed-workers-exited'
            # OCR rides inside the rapidocr wheel (models packaged, CPU-only,
            # no external executable). Render a numeric fixture and read it
            # back through the packaged engine.
            $ocr = @'
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from rapidocr import RapidOCR
image = Image.new('RGB', (450, 120), 'white')
try:
    font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 64)
except OSError:
    font = ImageFont.load_default(size=64)
ImageDraw.Draw(image).text((25, 15), '12345', font=font, fill='black')
engine = RapidOCR(params={'Global.log_level': 'WARNING'})
out = engine(np.asarray(image))
texts = ''.join(getattr(out, 'txts', None) or ())
print(texts)
assert '12345' in texts.replace(' ', ''), repr(texts)
'@ | Set-Content C:\SmokeFixtures\ocr_smoke.py -Encoding UTF8
            & $python C:\SmokeFixtures\ocr_smoke.py 2>&1 | Out-File C:\TestExport\ocr-fixture.txt
            if ($LASTEXITCODE -ne 0) { throw 'Bundled RapidOCR failed to recognize the numeric fixture.' }
            $result.checks += 'packaged-rapidocr-loaded','ocr-fixture-recognized'
            $result.externalDependencies = 'Legacy .doc conversion requires Microsoft Word; .docx needs no Word installation. Network drive workflows require the configured data locations.'
        }
        if ($recipe.app -eq '004_Peak_Tracer') {
            & $python (Join-Path $pythonApp 'peaktrace_core.py') --help 2>&1 | Out-File C:\TestExport\peaktrace-cli-help.txt
            if ($LASTEXITCODE -ne 0) { throw 'Packaged Peak Tracer CLI failed to start.' }
            @'
import sys, unittest
sys.path.insert(0, sys.argv[1])
suite = unittest.defaultTestLoader.discover(sys.argv[2], pattern='test_*.py')
assert suite.countTestCases() == 27, 'Expected AB1, evidence and neural model contracts'
result = unittest.TextTestRunner(stream=sys.stdout, verbosity=2).run(suite)
sys.exit(0 if result.wasSuccessful() else 1)
'@ | Set-Content C:\SmokeFixtures\run_contracts.py -Encoding UTF8
            & $python -I C:\SmokeFixtures\run_contracts.py $pythonApp C:\TestRunner\peak-tests 2>&1 | Out-File C:\TestExport\peaktrace-contracts.txt
            if ($LASTEXITCODE -ne 0) {throw 'Packaged synthetic AB1 contract tests failed.'}
            $result.checks += 'packaged-peak-v3-model-and-ab1-contracts-passed'
            $result.checks += 'peaktrace-backend-cli-started'
        }
        if ($recipe.app -eq '005_KM_Plotter') {
            "PATIENT_ID`tOS_MONTHS`tOS_STATUS`r`nP1`t5`t1`r`nP2`t10`t0`r`nP3`t15`t1`r`nP4`t20`t0" | Set-Content C:\SmokeFixtures\clinical.tsv
            $km = Evaluate '(async()=>{const base={clinicalPath:"C:\\SmokeFixtures\\clinical.tsv",timeColumn:"OS_MONTHS",eventColumn:"OS_STATUS",eventValues:["1"],noEventValues:["0"],variables:[]};const info=await window.api.info();const inspect=await window.api.run({...base,command:"inspect"});const analysis=await window.api.run({...base,command:"analyze"});const exported=await window.api.run({...base,command:"export"});return {info,inspect,analysis,exported};})()'
            $km | ConvertTo-Json -Depth 50 | Set-Content C:\TestExport\km-functional.json -Encoding UTF8
            if (!$km.inspect.ok -or !$km.analysis.ok -or !$km.exported.ok -or !$km.exported.base64) { throw 'KM inspect, analysis, or workbook export fixture failed.' }
            [IO.File]::WriteAllBytes('C:\TestExport\km-fixture-results.xlsx',[Convert]::FromBase64String($km.exported.base64))
            Add-Type -AssemblyName System.IO.Compression,System.IO.Compression.FileSystem
            $workbook = [IO.Compression.ZipFile]::OpenRead('C:\TestExport\km-fixture-results.xlsx')
            try {
                if (!$workbook.GetEntry('xl/workbook.xml') -or @($workbook.Entries | Where-Object {$_.FullName -like 'xl/worksheets/sheet*.xml'}).Count -lt 1) { throw 'KM export is not a valid XLSX workbook structure.' }
            } finally { $workbook.Dispose() }
            $result.checks += 'clinical-fixture-inspected','km-analysis-completed','xlsx-workbook-exported-and-zip-valid'
        }
    }
    if ($recipe.app -eq '007_Demo_Recorder') { Send-Cdp 'Emulation.setDeviceMetricsOverride' @{width=1440;height=1050;deviceScaleFactor=1;mobile=$false} | Out-Null; Start-Sleep -Seconds 1 }
    $screenshot = Send-Cdp 'Page.captureScreenshot' @{format='png';captureBeyondViewport=$false}
    [IO.File]::WriteAllBytes('C:\TestExport\screenshot.png',[Convert]::FromBase64String($screenshot.data))
    $result.status = 'smoke-passed'
    $result.limits = 'Automated checks cover renderer/preload and app-specific fixtures only; not a complete user acceptance test.'
} catch {
    $result.error = $_.ToString()
    if ($script:socket -and $script:socket.State -eq [Net.WebSockets.WebSocketState]::Open) {
        try { $failureScreenshot=Send-Cdp 'Page.captureScreenshot' @{format='png'}; [IO.File]::WriteAllBytes('C:\TestExport\screenshot.png',[Convert]::FromBase64String($failureScreenshot.data)) } catch {}
    }
} finally {
    $result.completedAt = (Get-Date).ToString('o')
    $result | ConvertTo-Json -Depth 15 | Set-Content C:\TestExport\smoke-result.tmp.json -Encoding UTF8
    Move-Item C:\TestExport\smoke-result.tmp.json C:\TestExport\smoke-result.json -Force
    if ($script:socket) { $script:socket.Dispose() }
}
# Keep the app visible for inspection. Host stops this specific Sandbox after reviewing exports.
