const { app, Tray, Menu, globalShortcut, BrowserWindow, ipcMain, clipboard, dialog } = require('electron');
const path = require('path');
const { exec } = require('child_process');
const https = require('https');
const { loadConfig } = require('./configLoader');

const config = loadConfig();

let tray = null;
let hiddenWindow = null;

// Ensure this runs purely as a single instance
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
}

function createHiddenWindow() {
  hiddenWindow = new BrowserWindow({
    width: 400,
    height: 400,
    show: false, // Keep it hidden
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });
  
  hiddenWindow.loadFile('renderer.html');
}

function requestJson(options) {
  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      let body = '';

      res.on('data', (chunk) => {
        body += chunk;
      });

      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(`HTTP ${res.statusCode}: ${body || 'Unknown error'}`));
          return;
        }

        try {
          resolve(JSON.parse(body));
        } catch (error) {
          reject(new Error(`Invalid JSON response: ${error.message}`));
        }
      });
    });

    req.on('error', (error) => reject(error));
    req.end();
  });
}

async function fetchDeepgramBalance() {
  if (!config.deepgram_key || config.deepgram_key === 'PASTE_DEEPGRAM_KEY_HERE') {
    return 'Missing key';
  }

  const headers = {
    Authorization: `Token ${config.deepgram_key}`,
    'Content-Type': 'application/json'
  };

  const extractAmount = (response) => {
    if (Array.isArray(response?.balances) && response.balances.length > 0) {
      const candidate = response.balances[0];
      const amount = Number(candidate?.amount);
      if (Number.isFinite(amount)) {
        const units = candidate?.units || 'credits';
        return `$${amount.toFixed(2)} ${units}`;
      }
    }

    if (response?.balance && Number.isFinite(Number(response.balance.amount))) {
      const amount = Number(response.balance.amount);
      const units = response.balance.units || 'credits';
      return `$${amount.toFixed(2)} ${units}`;
    }

    return null;
  };

  const mapDeepgramError = (error) => {
    const message = String(error?.message || 'Unknown error');
    if (message.includes('403') && message.includes('billing:read')) {
      return 'Key valid, but missing billing scope';
    }
    if (message.includes('INSUFFICIENT_PERMISSIONS')) {
      return 'Key valid, but insufficient permissions';
    }
    if (message.includes('401')) {
      return 'Invalid key';
    }
    return `Error (${message})`;
  };

  const directEndpoints = ['/v1/manage/balances', '/v1/balances'];
  for (const endpoint of directEndpoints) {
    try {
      const response = await requestJson({
        hostname: 'api.deepgram.com',
        path: endpoint,
        method: 'GET',
        headers
      });

      const parsed = extractAmount(response);
      if (parsed) {
        return parsed;
      }
    } catch (error) {
      if (String(error?.message || '').includes('403')) {
        return mapDeepgramError(error);
      }
      // Try next endpoint.
    }
  }

  try {
    // Fallback: resolve project ID then fetch project balances.
    const projects = await requestJson({
      hostname: 'api.deepgram.com',
      path: '/v1/projects',
      method: 'GET',
      headers
    });

    const firstProject = Array.isArray(projects?.projects) ? projects.projects[0] : null;
    const projectId = firstProject?.project_id || firstProject?.id;
    if (!projectId) {
      return 'Key valid (balance unavailable)';
    }

    const projectBalance = await requestJson({
      hostname: 'api.deepgram.com',
      path: `/v1/projects/${projectId}/balances`,
      method: 'GET',
      headers
    });

    const parsed = extractAmount(projectBalance);
    return parsed || 'Key valid (balance unavailable)';
  } catch (error) {
    return mapDeepgramError(error);
  }
}

async function fetchGroqBalance() {
  if (!config.grok_key) {
    return 'Missing key';
  }

  // Groq does not always expose credit endpoints for all accounts.
  // We try known endpoints and gracefully fall back.
  const headers = {
    Authorization: `Bearer ${config.grok_key}`,
    'Content-Type': 'application/json'
  };

  try {
    const credits = await requestJson({
      hostname: 'api.groq.com',
      path: '/openai/v1/dashboard/billing/credit_grants',
      method: 'GET',
      headers
    });

    const total = Number(credits?.total_granted || 0);
    const used = Number(credits?.total_used || 0);
    const available = Number.isFinite(total - used) ? total - used : null;

    if (available !== null) {
      return `$${available.toFixed(2)} credits`;
    }
  } catch (_) {
    // Continue to fallback check.
  }

  try {
    await requestJson({
      hostname: 'api.groq.com',
      path: '/openai/v1/models',
      method: 'GET',
      headers
    });
    return 'Key valid (check Groq console for credits)';
  } catch (error) {
    return `Error (${error.message})`;
  }
}

async function fetchBalances() {
  const [deepgram, grok] = await Promise.all([
    fetchDeepgramBalance(),
    fetchGroqBalance()
  ]);

  return { deepgram, grok };
}

function updateTrayMenu() {
  const contextMenu = Menu.buildFromTemplate([
    { label: 'VocalFlow Windows', enabled: false },
    { type: 'separator' },
    { 
      label: 'Check Balances', 
      click: async () => {
        const balances = await fetchBalances();
        dialog.showMessageBox({
          type: 'info',
          title: 'API Balances',
          message: `Deepgram Balance: ${balances.deepgram}\nGrok Balance: ${balances.grok}`
        });
      }
    },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]);
  if (tray) {
    tray.setContextMenu(contextMenu);
  }
}

app.whenReady().then(() => {
  // Hide dock icon on macOS if someone runs it there, but primarily for Windows
  if (app.dock) app.dock.hide();

  createHiddenWindow();

  tray = new Tray(path.join(__dirname, 'icon.png')); 
  // Note: we need an icon.png in the directory. We will use a dummy one.
  tray.setToolTip('VocalFlow');
  updateTrayMenu();

  // Register hotkey
  const hotkey = config.hotkey || 'Alt+Space';
  let isRecording = false;
  
  const ret = globalShortcut.register(hotkey, () => {
    if (!isRecording) {
      isRecording = true;
      tray.setImage(path.join(__dirname, 'icon.png')); // Add visual indication if needed
      hiddenWindow.webContents.send('start-recording');
      console.log('Started recording');
    } else {
      isRecording = false;
      hiddenWindow.webContents.send('stop-recording');
      console.log('Stopped recording');
    }
  });

  if (!ret) {
    dialog.showErrorBox(
      'Hotkey Registration Failed',
      `Unable to register hotkey: ${hotkey}. Update it in config.json and restart.`
    );
  }

});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

// IPC handler for text injection
ipcMain.on('inject-text', (event, text) => {
  console.log('Injecting text:', text);
  // Backup clipboard
  const previousText = clipboard.readText();
  
  // Set new text to clipboard
  clipboard.writeText(text);

  // Use powershell to simulate Ctrl+V
  const script = `
    $wshell = New-Object -ComObject wscript.shell;
    $wshell.SendKeys('^v');
  `;
  exec(`powershell -command "${script}"`, (error) => {
    if (error) {
      console.error('Failed to simulate paste:', error);
    }
    
    // Slight delay to allow paste to register before restoring clipboard
    setTimeout(() => {
      clipboard.writeText(previousText);
    }, 500);
  });
});
