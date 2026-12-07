const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");
const { fresh } = require("./build-state.cjs");

const root = path.resolve(__dirname, "..");
const url = "http://127.0.0.1:3000/";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function ready() {
  return new Promise((resolve) => {
    const request = http.get(url, (response) => {
      let text = "";
      response.on("data", (chunk) => (text += chunk));
      response.on("end", () =>
        resolve(response.statusCode === 200 && text.includes("Vibe Studio")),
      );
    });
    request.setTimeout(2000, () => request.destroy());
    request.on("error", () => resolve(false));
  });
}

function launchBrowserWindow(targetUrl) {
  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    path.join(process.env.LOCALAPPDATA || "", "Google\\Chrome\\Application\\chrome.exe"),
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ];
  const browserExe = candidates.find((p) => p && fs.existsSync(p));
  if (browserExe) {
    const child = spawn(browserExe, [`--app=${targetUrl}`], {
      detached: true,
      stdio: "ignore",
    });
    child.unref();
    return;
  }
  const fallback = spawn("explorer.exe", [targetUrl], {
    detached: true,
    windowsHide: true,
    stdio: "ignore",
  });
  fallback.unref();
}

function isStaleServer() {
  return new Promise((resolve) => {
    const request = http.get(url + "api/status", (response) => {
      let text = "";
      response.on("data", (chunk) => (text += chunk));
      response.on("end", () => {
        try {
          resolve(Boolean(JSON.parse(text).stale));
        } catch {
          resolve(false);
        }
      });
    });
    request.setTimeout(2000, () => request.destroy());
    request.on("error", () => resolve(false));
  });
}

function stopStaleServer() {
  if (process.platform !== "win32") return;
  try {
    const psCommand =
      "Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $_.OwningProcess); if ($p -and $p.Name -eq 'node.exe' -and $p.CommandLine -like '*editvideo*next*') { Stop-Process -Id $p.ProcessId -Force } }";
    execFileSync("powershell.exe", ["-NoProfile", "-Command", psCommand], {
      windowsHide: true,
      stdio: "ignore",
    });
  } catch {}
}

function openRotatingLog(logPath) {
  try {
    const stat = fs.statSync(logPath);
    if (stat.size > 512 * 1024) {
      const tail = fs.readFileSync(logPath, "utf8").slice(-128 * 1024);
      fs.writeFileSync(logPath, tail, "utf8");
    }
  } catch {}
  const fd = fs.openSync(logPath, "a");
  fs.writeSync(fd, `\n=== Launch ${new Date().toISOString()} ===\n`);
  return fd;
}

async function main() {
  fs.mkdirSync(path.join(root, "storage"), { recursive: true });
  const logPath = path.join(root, "storage", "launcher.log");
  let running = await ready();
  if (running && ((await isStaleServer()) || !fresh(root))) {
    stopStaleServer();
    for (let i = 0; i < 20; i++) {
      if (!(await ready())) {
        running = false;
        break;
      }
      await sleep(250);
    }
  }
  if (!running) {
    const log = openRotatingLog(logPath);
    const next = path.join(root, "node_modules", "next", "dist", "bin", "next");
    if (!fresh(root)) {
      await new Promise((resolve, reject) => {
        const build = spawn(
          process.execPath,
          [path.join(root, "scripts", "build.cjs")],
          { cwd: root, windowsHide: true, stdio: ["ignore", log, log] },
        );
        build.on("error", reject);
        build.on("exit", (code) =>
          code === 0
            ? resolve()
            : reject(new Error("Build failed. See storage/launcher.log.")),
        );
      });
    }
    const server = spawn(
      process.execPath,
      [next, "start", "--hostname", "127.0.0.1", "--port", "3000"],
      {
        cwd: root,
        detached: true,
        windowsHide: true,
        stdio: ["ignore", log, log],
      },
    );
    server.on("error", (error) =>
      fs.appendFileSync(
        path.join(root, "storage", "launcher.log"),
        error.stack + "\n",
      ),
    );
    server.unref();

    let available = false;
    for (let attempt = 0; attempt < 90; attempt++) {
      if (await ready()) {
        available = true;
        break;
      }
      await sleep(1000);
    }
    if (!available)
      throw new Error("Vibe Studio did not start. See storage/launcher.log.");
  }
  if (!process.argv.includes("--check")) {
    launchBrowserWindow(url);
  }
}

main().catch((error) => {
  fs.appendFileSync(
    path.join(root, "storage", "launcher.log"),
    new Date().toISOString() + " " + error.stack + "\n",
  );
  process.exitCode = 1;
});
