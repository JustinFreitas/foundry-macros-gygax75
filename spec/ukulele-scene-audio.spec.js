const fs = require('fs');
const path = require('path');
const babel = require('@babel/core');

const macroScript = fs.readFileSync(
  path.resolve(__dirname, '../scripts/ukulele-scene-audio.js'),
  'utf8'
);

const moduleScriptPath =
  'C:\\Users\\justi\\AppData\\Local\\FoundryVTT-Gygax75\\Data\\modules\\justins-gygax-75-module\\scripts\\ukulele-scene-sync.mjs';

function loadModuleScript() {
  const source = fs.readFileSync(moduleScriptPath, 'utf8');
  const transformed = babel.transformSync(source, {
    filename: 'ukulele-scene-sync.mjs',
    presets: [['@babel/preset-env', { targets: { node: 'current' } }]],
  });
  const mod = { exports: {} };
  const fn = new Function('module', 'exports', transformed.code);
  fn(mod, mod.exports);
  return mod.exports;
}

class MockDialogV2 {
  static instances = [];

  constructor(config) {
    this.config = config;
    this.element = document.createElement('div');
    this.element.innerHTML = typeof config.content === 'string' ? config.content : '';
    this.render = jest.fn(() => {
      for (const cb of this._listeners.render || []) {
        cb();
      }
    });
    this.close = jest.fn();
    this.wait = jest.fn(() => {
      throw new Error('DialogV2.wait() must not be called');
    });
    this._listeners = {};
    this.addEventListener = jest.fn((event, cb) => {
      if (!this._listeners[event]) this._listeners[event] = [];
      this._listeners[event].push(cb);
    });
    MockDialogV2.instances.push(this);
  }
}

function flushPromises() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function createMockHooks() {
  const onceHandlers = new Map();
  const onHandlers = new Map();
  return {
    onceHandlers,
    onHandlers,
    once: jest.fn((event, cb) => {
      const list = onceHandlers.get(event) || [];
      list.push(cb);
      onceHandlers.set(event, list);
    }),
    on: jest.fn((event, cb) => {
      const list = onHandlers.get(event) || [];
      list.push(cb);
      onHandlers.set(event, list);
    }),
    async emit(event, ...args) {
      const list = onHandlers.get(event) || [];
      for (const cb of list) {
        await cb(...args);
      }
    },
    async emitOnce(event, ...args) {
      const list = onceHandlers.get(event) || [];
      onceHandlers.delete(event);
      for (const cb of list) {
        await cb(...args);
      }
    },
  };
}

function createMockSettings(initial = {}) {
  const registered = new Map();
  const values = new Map(Object.entries(initial));
  return {
    registered,
    values,
    settings: registered,
    register: jest.fn((moduleId, key, config) => {
      registered.set(`${moduleId}.${key}`, config);
      if (!values.has(`${moduleId}.${key}`)) {
        values.set(`${moduleId}.${key}`, config.default);
      }
    }),
    get: jest.fn((moduleId, key) => values.get(`${moduleId}.${key}`)),
    set: jest.fn(async (moduleId, key, value) => {
      values.set(`${moduleId}.${key}`, value);
    }),
  };
}

function mockJsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

describe('justins-gygax-75-module/scripts/ukulele-scene-sync.mjs', () => {
  let hooks;
  let settings;
  let warnSpy;

  beforeEach(() => {
    localStorage.clear();
    delete globalThis.Gygax75Ukulele;
    delete globalThis.__gygax75UkuleleModuleLoaded;
    delete globalThis.__gygax75UkuleleRuntimeHookInstalled;

    hooks = createMockHooks();
    settings = createMockSettings();
    global.Hooks = hooks;
    global.game = {
      user: { id: 'gm-1', isGM: true },
      settings,
    };
    global.ui = {
      notifications: {
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
      },
    };
    global.fetch = jest.fn();
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  test('registers settings on init with ukuleleApiToken strictly in client scope', async () => {
    loadModuleScript();
    await hooks.emitOnce('init');

    expect(settings.registered.get('justins-gygax-75-module.ukuleleApiToken').scope).toBe('client');
    expect(settings.registered.get('justins-gygax-75-module.ukuleleEnabled').scope).toBe('world');
    expect(settings.registered.get('justins-gygax-75-module.ukuleleEnabled').default).toBe(false);
    expect(settings.registered.get('justins-gygax-75-module.ukuleleApiUrl').default).toBe(
      'https://justin-at.mywire.org:11111/api'
    );
    expect(settings.registered.get('justins-gygax-75-module.ukuleleGuildId').scope).toBe('world');
    expect(settings.registered.get('justins-gygax-75-module.ukuleleChannelId').default).toBe('owner');
    expect(settings.registered.get('justins-gygax-75-module.ukuleleFade').default).toBe(true);
    expect(settings.registered.get('justins-gygax-75-module.ukuleleFallbackToSceneName').default).toBe(false);
    expect(globalThis.Gygax75Ukulele).toEqual(
      expect.objectContaining({
        activatePresetByName: expect.any(Function),
        playSfx: expect.any(Function),
        getPresets: expect.any(Function),
        getConfig: expect.any(Function),
      })
    );
    expect(globalThis.__gygax75UkuleleModuleLoaded).toBe(true);
  });

  test('updateScene guards ignore non-GM, inactive updates, other userId, disabled, and missing token', async () => {
    loadModuleScript();
    await hooks.emitOnce('init');
    await settings.set('justins-gygax-75-module', 'ukuleleEnabled', true);
    await settings.set('justins-gygax-75-module', 'ukuleleGuildId', '12345');
    await settings.set('justins-gygax-75-module', 'ukuleleApiToken', 'secret-token');

    const scene = { name: 'Stonefast', flags: { gygax75: { ukulelePreset: 'Dungeon' } } };

    // Non-GM
    global.game.user.isGM = false;
    await hooks.emit('updateScene', scene, { active: true }, {}, 'gm-1');
    expect(global.fetch).not.toHaveBeenCalled();

    // Active not true
    global.game.user.isGM = true;
    await hooks.emit('updateScene', scene, { active: false }, {}, 'gm-1');
    await hooks.emit('updateScene', scene, { name: 'Renamed' }, {}, 'gm-1');
    expect(global.fetch).not.toHaveBeenCalled();

    // Different userId
    await hooks.emit('updateScene', scene, { active: true }, {}, 'gm-2');
    expect(global.fetch).not.toHaveBeenCalled();

    // Disabled
    await settings.set('justins-gygax-75-module', 'ukuleleEnabled', false);
    await hooks.emit('updateScene', scene, { active: true }, {}, 'gm-1');
    expect(global.fetch).not.toHaveBeenCalled();

    // Missing token
    await settings.set('justins-gygax-75-module', 'ukuleleEnabled', true);
    await settings.set('justins-gygax-75-module', 'ukuleleApiToken', '');
    await hooks.emit('updateScene', scene, { active: true }, {}, 'gm-1');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('activates preset and entry SFX with flag precedence and soft-fails on errors', async () => {
    loadModuleScript();
    await hooks.emitOnce('init');
    await settings.set('justins-gygax-75-module', 'ukuleleEnabled', true);
    await settings.set('justins-gygax-75-module', 'ukuleleApiUrl', 'https://justin-at.mywire.org:11111/api/');
    await settings.set('justins-gygax-75-module', 'ukuleleGuildId', '999');
    await settings.set('justins-gygax-75-module', 'ukuleleApiToken', 'tok-123');
    await settings.set('justins-gygax-75-module', 'ukuleleChannelId', 'owner');
    await settings.set('justins-gygax-75-module', 'ukuleleFade', true);

    global.fetch
      .mockResolvedValueOnce(mockJsonResponse({ id: 1, name: 'Mod Preset' }))
      .mockResolvedValueOnce(mockJsonResponse(null, 202));

    const scene = {
      name: 'Fallback Name',
      flags: {
        'justins-gygax-75-module': { ukulelePreset: 'Mod Preset', ukuleleSfx: 'local:horn' },
        gygax75: { ukulelePreset: 'Gygax Preset', ukuleleSfx: 'local:other' },
      },
    };

    await hooks.emit('updateScene', scene, { active: true }, {}, 'gm-1');
    await flushPromises();

    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(global.fetch).toHaveBeenNthCalledWith(
      1,
      'https://justin-at.mywire.org:11111/api/player/999/presets/by-name/Mod%20Preset/activate',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer tok-123',
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({ channelId: 'owner', fade: true, allowEmptyChannel: false }),
      })
    );
    expect(global.fetch).toHaveBeenNthCalledWith(
      2,
      'https://justin-at.mywire.org:11111/api/player/999/sfx',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ url: 'local:horn', channelId: 'owner', allowEmptyChannel: false }),
      })
    );

    // Fallback to scene name when enabled
    await settings.set('justins-gygax-75-module', 'ukuleleFallbackToSceneName', true);
    global.fetch.mockResolvedValueOnce(mockJsonResponse('Missing preset', 404));
    await hooks.emit('updateScene', { name: 'Ingot Inn', flags: {} }, { active: true }, {}, 'gm-1');
    await flushPromises();

    expect(global.fetch).toHaveBeenLastCalledWith(
      'https://justin-at.mywire.org:11111/api/player/999/presets/by-name/Ingot%20Inn/activate',
      expect.any(Object)
    );
    expect(console.warn).toHaveBeenCalled();
    expect(global.ui.notifications.warn).toHaveBeenCalledWith(
      expect.stringContaining('Ingot Inn')
    );
  });
});

describe('scripts/ukulele-scene-audio.js macro', () => {
  let hooks;
  let settings;
  let mockScene;

  beforeEach(() => {
    MockDialogV2.instances = [];
    localStorage.clear();
    delete globalThis.Gygax75Ukulele;
    delete globalThis.__gygax75UkuleleModuleLoaded;
    delete globalThis.__gygax75UkuleleRuntimeHookInstalled;

    hooks = createMockHooks();
    settings = createMockSettings();
    mockScene = {
      id: 'scene-1',
      name: 'Stonefast <Level 1>',
      flags: {
        gygax75: {
          ukulelePreset: 'Dungeon',
          ukuleleSfx: 'local:door',
        },
      },
      setFlag: jest.fn(async (ns, key, val) => {
        if (!mockScene.flags[ns]) mockScene.flags[ns] = {};
        mockScene.flags[ns][key] = val;
      }),
      unsetFlag: jest.fn(async (ns, key) => {
        if (mockScene.flags[ns]) delete mockScene.flags[ns][key];
      }),
    };

    global.Hooks = hooks;
    global.game = {
      user: { id: 'gm-1', isGM: true },
      settings,
      scenes: { active: mockScene },
    };
    global.canvas = { scene: mockScene };
    global.foundry = {
      applications: { api: { DialogV2: MockDialogV2 } },
    };
    global.ui = {
      notifications: {
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
      },
    };
    global.fetch = jest.fn();
  });

  test('warns non-GM users and does not open dialog', () => {
    global.game.user.isGM = false;
    eval(macroScript);
    expect(global.ui.notifications.warn).toHaveBeenCalledWith(
      'Only a GM can configure Ukulele scene audio.'
    );
    expect(MockDialogV2.instances).toHaveLength(0);
  });

  test('opens DialogV2 with OSE classes, width 480, auto height, and force render without .wait()', () => {
    eval(macroScript);
    expect(MockDialogV2.instances).toHaveLength(1);
    const dlg = MockDialogV2.instances[0];
    expect(dlg.config.classes).toEqual(['ose', 'dialog']);
    expect(dlg.config.position).toEqual({ width: 480, height: 'auto' });
    expect(dlg.config.content).toContain('Stonefast &lt;Level 1&gt;');
    expect(dlg.addEventListener).toHaveBeenCalledWith('render', expect.any(Function));
    expect(dlg.render).toHaveBeenCalledWith({ force: true });
    expect(dlg.wait).not.toHaveBeenCalled();
  });

  test('fetches live presets, binds/clears scene flags, and test-fires preset and SFX', async () => {
    localStorage.setItem(
      'ukulele_foundry_config',
      JSON.stringify({
        enabled: true,
        apiUrl: 'https://justin-at.mywire.org:11111/api',
        guildId: '555',
        apiToken: 'tok-abc',
        channelId: 'owner',
        fade: true,
        fallbackToSceneName: false,
      })
    );

    global.fetch
      .mockResolvedValueOnce(
        mockJsonResponse([
          { id: 1, name: 'Dungeon' },
          { id: 2, name: 'Combat <Boss>' },
        ])
      )
      .mockResolvedValueOnce(mockJsonResponse({ id: 2, name: 'Combat <Boss>' }))
      .mockResolvedValueOnce(mockJsonResponse(null, 202));

    eval(macroScript);
    await flushPromises();

    const root = MockDialogV2.instances[0].element;
    const select = root.querySelector('#ukPresetSelect');
    const presetInput = root.querySelector('#ukPresetInput');
    const sfxInput = root.querySelector('#ukSfxInput');

    expect(global.fetch).toHaveBeenCalledWith(
      'https://justin-at.mywire.org:11111/api/player/555/presets',
      expect.objectContaining({ method: 'GET' })
    );
    expect([...select.options].map((o) => o.value)).toEqual(['', 'Dungeon', 'Combat <Boss>']);

    // Select a preset and bind it
    select.value = 'Combat <Boss>';
    select.dispatchEvent(new Event('change'));
    expect(presetInput.value).toBe('Combat <Boss>');

    sfxInput.value = 'local:roar';
    root.querySelector('#ukBindSceneBtn').click();
    await flushPromises();
    expect(mockScene.setFlag).toHaveBeenCalledWith('gygax75', 'ukulelePreset', 'Combat <Boss>');
    expect(mockScene.setFlag).toHaveBeenCalledWith('gygax75', 'ukuleleSfx', 'local:roar');

    // Test preset and test SFX
    root.querySelector('#ukTestPresetBtn').click();
    await flushPromises();
    expect(global.fetch).toHaveBeenNthCalledWith(
      2,
      'https://justin-at.mywire.org:11111/api/player/555/presets/by-name/Combat%20%3CBoss%3E/activate',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ channelId: 'owner', fade: true, allowEmptyChannel: true }),
      })
    );

    root.querySelector('#ukTestSfxBtn').click();
    await flushPromises();
    expect(global.fetch).toHaveBeenNthCalledWith(
      3,
      'https://justin-at.mywire.org:11111/api/player/555/sfx',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ url: 'local:roar', channelId: 'owner', allowEmptyChannel: true }),
      })
    );

    // Clear binding
    root.querySelector('#ukClearSceneBtn').click();
    await flushPromises();
    expect(mockScene.unsetFlag).toHaveBeenCalledWith('gygax75', 'ukulelePreset');
    expect(mockScene.unsetFlag).toHaveBeenCalledWith('gygax75', 'ukuleleSfx');
    expect(presetInput.value).toBe('');
    expect(sfxInput.value).toBe('');
  });

  test('saves to module settings when registered without installing fallback runtime hook', async () => {
    const mod = loadModuleScript();
    await hooks.emitOnce('init');

    eval(macroScript);
    const root = MockDialogV2.instances[0].element;
    root.querySelector('#ukEnabledInput').checked = true;
    root.querySelector('#ukGuildIdInput').value = '777';
    root.querySelector('#ukApiTokenInput').value = 'client-secret';
    root.querySelector('#ukChannelIdInput').value = 'vc-9';
    root.querySelector('#ukFadeInput').checked = false;
    root.querySelector('#ukFallbackNameInput').checked = true;

    root.querySelector('#ukSaveConfigBtn').click();
    await flushPromises();

    expect(settings.set).toHaveBeenCalledWith('justins-gygax-75-module', 'ukuleleEnabled', true);
    expect(settings.set).toHaveBeenCalledWith('justins-gygax-75-module', 'ukuleleGuildId', '777');
    expect(settings.set).toHaveBeenCalledWith('justins-gygax-75-module', 'ukuleleApiToken', 'client-secret');
    expect(settings.set).toHaveBeenCalledWith('justins-gygax-75-module', 'ukuleleChannelId', 'vc-9');
    expect(settings.set).toHaveBeenCalledWith('justins-gygax-75-module', 'ukuleleFade', false);
    expect(settings.set).toHaveBeenCalledWith('justins-gygax-75-module', 'ukuleleFallbackToSceneName', true);
    expect(globalThis.__gygax75UkuleleRuntimeHookInstalled).toBeUndefined();
    expect(mod.getConfig().apiToken).toBe('client-secret');
  });

  test('falls back to localStorage and installs a single runtime updateScene hook before Foundry restart', async () => {
    global.fetch.mockResolvedValue(mockJsonResponse({ id: 1, name: 'Town' }));

    eval(macroScript);
    const root = MockDialogV2.instances[0].element;
    root.querySelector('#ukEnabledInput').checked = true;
    root.querySelector('#ukGuildIdInput').value = '888';
    root.querySelector('#ukApiTokenInput').value = 'local-tok';
    root.querySelector('#ukSaveConfigBtn').click();
    await flushPromises();

    const stored = JSON.parse(localStorage.getItem('ukulele_foundry_config'));
    expect(stored).toEqual({
      enabled: true,
      apiUrl: 'https://justin-at.mywire.org:11111/api',
      guildId: '888',
      apiToken: 'local-tok',
      channelId: 'owner',
      fade: true,
      fallbackToSceneName: false,
    });
    expect(globalThis.__gygax75UkuleleRuntimeHookInstalled).toBe(true);
    expect(hooks.on).toHaveBeenCalledTimes(1);

    // Saving again does not register a duplicate hook
    root.querySelector('#ukSaveConfigBtn').click();
    await flushPromises();
    expect(hooks.on).toHaveBeenCalledTimes(1);

    // Runtime hook triggers on scene activation
    await hooks.emit(
      'updateScene',
      { name: 'Ingot Inn', flags: { gygax75: { ukulelePreset: 'Town' } } },
      { active: true },
      {},
      'gm-1'
    );
    await flushPromises();
    expect(global.fetch).toHaveBeenCalledWith(
      'https://justin-at.mywire.org:11111/api/player/888/presets/by-name/Town/activate',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ channelId: 'owner', fade: true, allowEmptyChannel: false }),
      })
    );
  });
});
