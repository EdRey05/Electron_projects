const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');

// Capture loss is not a Stop action. Keep independently readable fragments,
// reacquire the normal desktop, then remux the pieces without re-encoding.
class RecordingSession {
  constructor({ executable, args, file, run, notify, finished, spawnProcess = spawn, retryMs = 1000, maxRetries = 300 }) {
    Object.assign(this, { executable, args, file, run, notify, finished, spawnProcess, retryMs, maxRetries });
    this.directory = fs.mkdtempSync(path.join(path.dirname(file), '.session-'));
    this.parts = [];
    this.retries = 0;
    this.interruptions = 0;
    this.requestedStop = false;
    this.finalizing = false;
  }

  start() { this.launch(); }

  launch() {
    if (this.requestedStop) return this.finalize();
    const part = path.join(this.directory, randomUUID() + '.mp4');
    let log = '', sawFrames = false;
    const child = this.spawnProcess(this.executable, [...this.args,
      '-g', '30', '-movflags', '+frag_keyframe+empty_moov+default_base_moof',
      '-frag_duration', '1000000', '-flush_packets', '1', part
    ], { windowsHide: true });
    this.child = child;
    child.stdin.on('error', () => {});
    child.stderr.on('data', data => {
      log = (log + data).slice(-6000);
      if (/frame=\s*[1-9]/.test(log) && !sawFrames) {
        sawFrames = true;
        this.retries = 0;
        this.notify({ phase: 'recording', interruptions: this.interruptions });
      }
    });
    child.on('error', error => { log += '\n' + error.message; });
    child.on('close', async code => {
      clearTimeout(this.killTimer);
      this.child = null;
      // A fragmented MP4 can survive a killed capture worker, unlike ordinary MP4.
      if (fs.existsSync(part) && fs.statSync(part).size > 1000) this.parts.push(part);
      else if (fs.existsSync(part)) fs.unlinkSync(part);
      if (this.requestedStop) return this.finalize();
      const fatal = /No space left|disk full|error writing|Error opening output|Error opening encoder|Cannot load|not recognized|ENOENT/i.test(log);
      if (fatal || ++this.retries > this.maxRetries) {
        this.warning = fatal ? 'Capture stopped because the recording engine could not continue.' : 'The screen did not return within five minutes. Available footage was saved.';
        fs.writeFileSync(path.join(this.directory, 'capture-error.txt'), `Exit ${code}\n${log}`);
        return this.finalize();
      }
      if (sawFrames || this.interruptions === 0) this.interruptions++;
      this.notify({ phase: 'recovering', interruptions: this.interruptions });
      this.retryTimer = setTimeout(() => this.launch(), this.retryMs);
    });
  }

  stop() {
    this.requestedStop = true;
    clearTimeout(this.retryTimer);
    this.notify({ phase: 'saving' });
    if (this.child) {
      this.child.stdin.write('q');
      this.killTimer = setTimeout(() => this.child?.kill(), 20000);
    } else this.finalize();
  }

  async finalize() {
    if (this.finalizing) return;
    this.finalizing = true;
    clearTimeout(this.retryTimer);
    this.notify({ phase: 'saving' });
    const output = path.join(path.dirname(this.file), '.partial-' + path.basename(this.file));
    try {
      const valid = [];
      for (const part of this.parts) {
        try {
          await this.run(['-v', 'error', '-i', part, '-t', '0', '-f', 'null', '-']);
          valid.push(part);
        } catch { /* Retain invalid fragments in the session folder if none can be saved. */ }
      }
      if (!valid.length) throw Error('No readable video was captured. Check the source and available disk space.');
      // Relative generated UUID names avoid quoting issues with user filenames.
      const list = path.join(this.directory, 'parts.txt');
      fs.writeFileSync(list, valid.map(p => `file '${path.basename(p)}'`).join('\n') + '\n');
      await this.run(['-hide_banner', '-y', '-f', 'concat', '-safe', '1', '-i', list,
        '-map', '0:v:0', '-map', '0:a?', '-c', 'copy', '-movflags', '+faststart', output]);
      fs.renameSync(output, this.file);
      fs.rmSync(this.directory, { recursive: true });
      this.finished({ completed: path.basename(this.file), interruptions: this.interruptions, warning: this.warning || null });
    } catch (error) {
      if (fs.existsSync(this.file) && fs.statSync(this.file).size === 0) fs.unlinkSync(this.file);
      // Preserve pieces for manual recovery rather than deleting valuable footage.
      this.finished({ error: error.message + ' Recovery files: ' + this.directory, completed: null });
    }
  }
}

module.exports = { RecordingSession };
