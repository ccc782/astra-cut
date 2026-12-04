import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Project root: electron/core/analysis -> ../../.. */
export const projectRoot = path.resolve(__dirname, '..', '..', '..');

export function pythonBin(settings = {}) {
  return (
    settings?.analysis?.pythonPath ||
    process.env.ASTRACUT_PYTHON ||
    (process.platform === 'win32' ? 'python' : 'python3')
  );
}

export function pythonScript(name) {
  return path.join(projectRoot, 'python', name);
}

/**
 * Run a Python helper with a JSON job file. Resolves with the collected
 * stdout/stderr; rejects with the same payload plus the exit code.
 */
export function runPython(settings, scriptName, jobPath, { timeoutMs = 30 * 60_000, onStdout } = {}) {
  return new Promise((resolve, reject) => {
    const bin = pythonBin(settings);
    const script = pythonScript(scriptName);
    const child = spawn(bin, [script, '--job', jobPath], {
      cwd: projectRoot,
      windowsHide: true,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error(`${scriptName} 超时（${Math.round(timeoutMs / 1000)}s）`));
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      stdout += text;
      onStdout?.(text);
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`${bin} 启动失败: ${err.message}`));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(Object.assign(new Error(`${scriptName} 退出码 ${code}\n${(stderr || stdout).slice(-2500)}`), { code, stdout, stderr }));
    });
  });
}

/** Parse `@@TAG {json}` lines emitted by the Python bridges. */
export function parseTaggedLines(text, tag, onPayload) {
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith(`@@${tag} `)) continue;
    try {
      onPayload(JSON.parse(line.slice(tag.length + 3)));
    } catch {
      /* ignore malformed progress line */
    }
  }
}
