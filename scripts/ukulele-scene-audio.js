// Macro: Ukulele Scene Audio (GM Config & Scene-Binding)
// Verified against Foundry V14 ApplicationV2 / DialogV2
(() => {
  const MODULE_ID = "justins-gygax-75-module";
  const FALLBACK_STORAGE_KEY = "ukulele_foundry_config";
  const DEFAULT_API_URL = "https://justin-at.mywire.org:11111/api";
  const DEFAULT_CHANNEL_ID = "owner";

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function normalizeApiUrl(rawUrl) {
    return String(rawUrl || "").trim().replace(/\/+$/, "");
  }

  function isModuleSettingsRegistered() {
    const settingsMap = globalThis.game?.settings?.settings;
    if (settingsMap && typeof settingsMap.has === "function") {
      return settingsMap.has(`${MODULE_ID}.ukuleleEnabled`);
    }
    return false;
  }

  function readFallbackConfig() {
    try {
      const raw = globalThis.localStorage?.getItem(FALLBACK_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function writeFallbackConfig(cfg) {
    globalThis.localStorage?.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(cfg));
  }

  function readConfig() {
    if (globalThis.Gygax75Ukulele?.getConfig) {
      return globalThis.Gygax75Ukulele.getConfig();
    }
    const fallback = readFallbackConfig();
    if (isModuleSettingsRegistered()) {
      const get = (key, def) => {
        try {
          const val = globalThis.game.settings.get(MODULE_ID, key);
          return val === undefined ? def : val;
        } catch {
          return def;
        }
      };
      return {
        enabled: Boolean(get("ukuleleEnabled", fallback.enabled ?? false)),
        apiUrl: normalizeApiUrl(get("ukuleleApiUrl", fallback.apiUrl ?? DEFAULT_API_URL)),
        guildId: String(get("ukuleleGuildId", fallback.guildId ?? "")).trim(),
        apiToken: String(get("ukuleleApiToken", fallback.apiToken ?? "")).trim(),
        channelId: String(get("ukuleleChannelId", fallback.channelId ?? DEFAULT_CHANNEL_ID)).trim() || DEFAULT_CHANNEL_ID,
        fade: Boolean(get("ukuleleFade", fallback.fade ?? true)),
        fallbackToSceneName: Boolean(get("ukuleleFallbackToSceneName", fallback.fallbackToSceneName ?? false)),
      };
    }
    return {
      enabled: Boolean(fallback.enabled ?? false),
      apiUrl: normalizeApiUrl(fallback.apiUrl ?? DEFAULT_API_URL),
      guildId: String(fallback.guildId ?? "").trim(),
      apiToken: String(fallback.apiToken ?? "").trim(),
      channelId: String(fallback.channelId ?? DEFAULT_CHANNEL_ID).trim() || DEFAULT_CHANNEL_ID,
      fade: Boolean(fallback.fade ?? true),
      fallbackToSceneName: Boolean(fallback.fallbackToSceneName ?? false),
    };
  }

  async function saveConfig(cfg) {
    const normalized = {
      enabled: Boolean(cfg.enabled),
      apiUrl: normalizeApiUrl(cfg.apiUrl) || DEFAULT_API_URL,
      guildId: String(cfg.guildId || "").trim(),
      apiToken: String(cfg.apiToken || "").trim(),
      channelId: String(cfg.channelId || "").trim() || DEFAULT_CHANNEL_ID,
      fade: Boolean(cfg.fade),
      fallbackToSceneName: Boolean(cfg.fallbackToSceneName),
    };

    if (isModuleSettingsRegistered()) {
      await globalThis.game.settings.set(MODULE_ID, "ukuleleEnabled", normalized.enabled);
      await globalThis.game.settings.set(MODULE_ID, "ukuleleApiUrl", normalized.apiUrl);
      await globalThis.game.settings.set(MODULE_ID, "ukuleleGuildId", normalized.guildId);
      await globalThis.game.settings.set(MODULE_ID, "ukuleleApiToken", normalized.apiToken);
      await globalThis.game.settings.set(MODULE_ID, "ukuleleChannelId", normalized.channelId);
      await globalThis.game.settings.set(MODULE_ID, "ukuleleFade", normalized.fade);
      await globalThis.game.settings.set(MODULE_ID, "ukuleleFallbackToSceneName", normalized.fallbackToSceneName);
      return { mode: "module", config: normalized };
    }

    writeFallbackConfig(normalized);
    ensureRuntimeHookInstalled();
    return { mode: "localStorage", config: normalized };
  }

  function assertConnectionConfig(cfg) {
    if (!cfg.apiUrl) throw new Error("Ukulele API URL is required.");
    if (!cfg.guildId) throw new Error("Ukulele Guild ID is required.");
    if (!cfg.apiToken) throw new Error("Ukulele API Token is required.");
  }

  async function apiRequest(path, options, cfg) {
    assertConnectionConfig(cfg);
    const url = `${normalizeApiUrl(cfg.apiUrl)}${path}`;
    const headers = {
      Authorization: `Bearer ${cfg.apiToken}`,
      ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    };
    const response = await globalThis.fetch(url, { ...options, headers });
    if (!response.ok) {
      let detail = "";
      try {
        detail = (await response.text()) || "";
      } catch {
        detail = "";
      }
      const err = new Error(`Ukulele API ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`);
      err.status = response.status;
      throw err;
    }
    if (response.status === 204 || response.status === 202) return null;
    try {
      return await response.json();
    } catch {
      return null;
    }
  }

  async function fetchPresets(cfg) {
    if (globalThis.Gygax75Ukulele?.getPresets) {
      return globalThis.Gygax75Ukulele.getPresets(cfg);
    }
    const data = await apiRequest(`/player/${encodeURIComponent(cfg.guildId)}/presets`, { method: "GET" }, cfg);
    return Array.isArray(data) ? data : [];
  }

  async function activatePreset(presetName, cfg, allowEmptyChannel = false) {
    if (globalThis.Gygax75Ukulele?.activatePresetByName) {
      return globalThis.Gygax75Ukulele.activatePresetByName(presetName, {
        config: cfg,
        channelId: cfg.channelId,
        fade: cfg.fade,
        allowEmptyChannel,
      });
    }
    return apiRequest(
      `/player/${encodeURIComponent(cfg.guildId)}/presets/by-name/${encodeURIComponent(presetName)}/activate`,
      {
        method: "POST",
        body: JSON.stringify({
          channelId: cfg.channelId || DEFAULT_CHANNEL_ID,
          fade: Boolean(cfg.fade),
          allowEmptyChannel: Boolean(allowEmptyChannel),
        }),
      },
      cfg
    );
  }

  async function fireSfx(sfxUrl, cfg, allowEmptyChannel = false) {
    if (globalThis.Gygax75Ukulele?.playSfx) {
      return globalThis.Gygax75Ukulele.playSfx(sfxUrl, {
        config: cfg,
        channelId: cfg.channelId,
        allowEmptyChannel,
      });
    }
    return apiRequest(
      `/player/${encodeURIComponent(cfg.guildId)}/sfx`,
      {
        method: "POST",
        body: JSON.stringify({
          url: sfxUrl,
          channelId: cfg.channelId || DEFAULT_CHANNEL_ID,
          allowEmptyChannel: Boolean(allowEmptyChannel),
        }),
      },
      cfg
    );
  }

  function resolveSceneFlags(scene, cfg) {
    const modFlags = scene?.flags?.[MODULE_ID] || {};
    const gygaxFlags = scene?.flags?.gygax75 || {};
    return {
      preset: String(modFlags.ukulelePreset || gygaxFlags.ukulelePreset || "").trim(),
      sfx: String(modFlags.ukuleleSfx || gygaxFlags.ukuleleSfx || "").trim(),
      fallbackPreset: cfg?.fallbackToSceneName ? String(scene?.name || "").trim() : "",
    };
  }

  function ensureRuntimeHookInstalled() {
    if (globalThis.__gygax75UkuleleModuleLoaded || isModuleSettingsRegistered()) return false;
    if (globalThis.__gygax75UkuleleRuntimeHookInstalled) return false;
    if (!globalThis.Hooks || typeof globalThis.Hooks.on !== "function") return false;

    globalThis.__gygax75UkuleleRuntimeHookInstalled = true;
    globalThis.Hooks.on("updateScene", (scene, change, options, userId) => {
      if (!globalThis.game?.user?.isGM || change?.active !== true) return;
      if (userId && userId !== globalThis.game.user.id) return;

      const cfg = readConfig();
      if (!cfg.enabled || !cfg.apiUrl || !cfg.guildId || !cfg.apiToken) return;

      const flags = resolveSceneFlags(scene, cfg);
      const presetName = flags.preset || flags.fallbackPreset;
      const sfxUrl = flags.sfx;
      if (!presetName && !sfxUrl) return;

      if (presetName) {
        activatePreset(presetName, cfg, false).catch((err) => {
          const msg = `Ukulele: Could not activate preset "${presetName}" (${err?.message || err}).`;
          console.warn("[Gygax75 Ukulele Runtime]", msg, err);
          globalThis.ui?.notifications?.warn?.(msg);
        });
      }
      if (sfxUrl) {
        fireSfx(sfxUrl, cfg, false).catch((err) => {
          const msg = `Ukulele: Could not play entry SFX "${sfxUrl}" (${err?.message || err}).`;
          console.warn("[Gygax75 Ukulele Runtime]", msg, err);
          globalThis.ui?.notifications?.warn?.(msg);
        });
      }
    });
    return true;
  }

  if (!globalThis.game?.user?.isGM) {
    globalThis.ui?.notifications?.warn?.("Only a GM can configure Ukulele scene audio.");
    return;
  }

  const targetScene = globalThis.canvas?.scene || globalThis.game?.scenes?.active || null;
  const initialConfig = readConfig();
  const moduleReady = isModuleSettingsRegistered();
  const currentFlags = targetScene ? resolveSceneFlags(targetScene, initialConfig) : { preset: "", sfx: "", fallbackPreset: "" };

  const content = `
    <div class="ukulele-scene-audio-form" style="display:flex;flex-direction:column;gap:10px;font-size:13px;">
      <div style="padding:8px 10px;border-radius:4px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);">
        <div style="font-weight:bold;color:#e2d6b5;">Target Scene: ${escapeHtml(targetScene ? targetScene.name : "None (open a scene first)")}</div>
        <div style="font-size:11px;color:#a0aec0;margin-top:2px;">
          Storage: ${moduleReady ? "Module settings (token stored locally in browser client scope)" : "Browser localStorage fallback (restart Foundry to activate module hook)"}
        </div>
      </div>

      <fieldset style="border:1px solid rgba(255,255,255,0.15);border-radius:4px;padding:8px 10px;margin:0;">
        <legend style="padding:0 4px;font-weight:bold;">Scene Audio Binding</legend>
        <div style="display:flex;flex-direction:column;gap:6px;">
          <label style="display:flex;flex-direction:column;gap:2px;">
            <span>Preset Name</span>
            <div style="display:flex;gap:4px;">
              <select id="ukPresetSelect" style="flex:1;min-width:0;">
                <option value="">-- Choose a live preset --</option>
                ${currentFlags.preset ? `<option value="${escapeHtml(currentFlags.preset)}" selected>${escapeHtml(currentFlags.preset)}</option>` : ""}
              </select>
              <button type="button" id="ukLoadPresetsBtn" style="width:auto;padding:0 10px;white-space:nowrap;">Refresh</button>
            </div>
          </label>
          <input type="text" id="ukPresetInput" value="${escapeHtml(currentFlags.preset)}" placeholder="Or type preset name manually" />

          <label style="display:flex;flex-direction:column;gap:2px;">
            <span>Optional Entry SFX (URL or Local Path)</span>
            <input type="text" id="ukSfxInput" value="${escapeHtml(currentFlags.sfx)}" placeholder="e.g. local:... or https://..." />
          </label>

          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:2px;">
            <button type="button" id="ukBindSceneBtn" ${targetScene ? "" : "disabled"} style="width:auto;padding:0 10px;">Save Binding</button>
            <button type="button" id="ukClearSceneBtn" ${targetScene ? "" : "disabled"} style="width:auto;padding:0 10px;">Clear Binding</button>
            <button type="button" id="ukTestPresetBtn" style="width:auto;padding:0 10px;">Test Preset</button>
            <button type="button" id="ukTestSfxBtn" style="width:auto;padding:0 10px;">Test SFX</button>
          </div>
        </div>
      </fieldset>

      <fieldset style="border:1px solid rgba(255,255,255,0.15);border-radius:4px;padding:8px 10px;margin:0;">
        <legend style="padding:0 4px;font-weight:bold;">Ukulele Connection Settings</legend>
        <div style="display:flex;flex-direction:column;gap:6px;">
          <label style="display:flex;align-items:center;gap:6px;">
            <input type="checkbox" id="ukEnabledInput" ${initialConfig.enabled ? "checked" : ""} />
            <span>Enable Auto-Scene Sync</span>
          </label>
          <label style="display:flex;flex-direction:column;gap:2px;">
            <span>API URL</span>
            <input type="text" id="ukApiUrlInput" value="${escapeHtml(initialConfig.apiUrl)}" />
          </label>
          <div style="display:flex;gap:6px;">
            <label style="display:flex;flex-direction:column;gap:2px;flex:1;">
              <span>Guild ID</span>
              <input type="text" id="ukGuildIdInput" value="${escapeHtml(initialConfig.guildId)}" />
            </label>
            <label style="display:flex;flex-direction:column;gap:2px;flex:1;">
              <span>Voice Channel ID / owner</span>
              <input type="text" id="ukChannelIdInput" value="${escapeHtml(initialConfig.channelId)}" />
            </label>
          </div>
          <label style="display:flex;flex-direction:column;gap:2px;">
            <span>API Token (Local Browser Only)</span>
            <input type="password" id="ukApiTokenInput" value="${escapeHtml(initialConfig.apiToken)}" autocomplete="off" />
          </label>
          <div style="display:flex;gap:14px;align-items:center;">
            <label style="display:flex;align-items:center;gap:6px;">
              <input type="checkbox" id="ukFadeInput" ${initialConfig.fade ? "checked" : ""} />
              <span>Crossfade</span>
            </label>
            <label style="display:flex;align-items:center;gap:6px;">
              <input type="checkbox" id="ukFallbackNameInput" ${initialConfig.fallbackToSceneName ? "checked" : ""} />
              <span>Fallback to Scene Name</span>
            </label>
          </div>
          <div>
            <button type="button" id="ukSaveConfigBtn" style="width:auto;padding:0 12px;">Save Settings</button>
          </div>
        </div>
      </fieldset>

      <div id="ukStatusText" style="min-height:18px;font-size:12px;color:#cbd5e0;"></div>
    </div>
  `;

  const dialog = new foundry.applications.api.DialogV2({
    window: { title: "Ukulele Scene Audio", resizable: false },
    classes: ["ose", "dialog"],
    position: { width: 480, height: "auto" },
    content,
    buttons: [
      {
        action: "close",
        label: "Close",
      },
    ],
  });

  dialog.addEventListener("render", () => {
    const root = dialog.element;
    const presetSelect = root.querySelector("#ukPresetSelect");
    const presetInput = root.querySelector("#ukPresetInput");
    const sfxInput = root.querySelector("#ukSfxInput");
    const statusText = root.querySelector("#ukStatusText");

    const setStatus = (text, level = "info") => {
      if (statusText) {
        statusText.textContent = text;
        statusText.style.color = level === "error" ? "#f87171" : level === "success" ? "#4ade80" : "#cbd5e0";
      }
    };

    const readFormConfig = () => ({
      enabled: Boolean(root.querySelector("#ukEnabledInput")?.checked),
      apiUrl: normalizeApiUrl(root.querySelector("#ukApiUrlInput")?.value),
      guildId: String(root.querySelector("#ukGuildIdInput")?.value || "").trim(),
      apiToken: String(root.querySelector("#ukApiTokenInput")?.value || "").trim(),
      channelId: String(root.querySelector("#ukChannelIdInput")?.value || "").trim() || DEFAULT_CHANNEL_ID,
      fade: Boolean(root.querySelector("#ukFadeInput")?.checked),
      fallbackToSceneName: Boolean(root.querySelector("#ukFallbackNameInput")?.checked),
    });

    const populatePresets = async (silentOnMissingConfig = false) => {
      const cfg = readFormConfig();
      if (!cfg.apiUrl || !cfg.guildId || !cfg.apiToken) {
        if (!silentOnMissingConfig) {
          setStatus("Enter API URL, Guild ID, and API Token before loading presets.", "error");
        }
        return;
      }
      try {
        setStatus("Loading presets from Ukulele...");
        const presets = await fetchPresets(cfg);
        if (presetSelect) {
          const desired = String(presetInput?.value || currentFlags.preset || "").trim();
          presetSelect.innerHTML = "";
          const placeholder = document.createElement("option");
          placeholder.value = "";
          placeholder.textContent = presets.length ? "-- Choose a live preset --" : "-- No presets found --";
          presetSelect.appendChild(placeholder);

          let matched = false;
          for (const preset of presets) {
            const name = String(preset?.name || "").trim();
            if (!name) continue;
            const opt = document.createElement("option");
            opt.value = name;
            opt.textContent = name;
            if (name === desired) {
              opt.selected = true;
              matched = true;
            }
            presetSelect.appendChild(opt);
          }

          if (desired && !matched) {
            const custom = document.createElement("option");
            custom.value = desired;
            custom.textContent = `${desired} (not in server list)`;
            custom.selected = true;
            presetSelect.appendChild(custom);
          }
        }
        setStatus(`Loaded ${presets.length} preset(s).`, "success");
      } catch (err) {
        const msg = `Failed to load presets: ${err?.message || err}`;
        setStatus(msg, "error");
        globalThis.ui?.notifications?.warn?.(msg);
      }
    };

    if (presetSelect && presetInput) {
      presetSelect.addEventListener("change", () => {
        if (presetSelect.value) {
          presetInput.value = presetSelect.value;
        }
      });
    }

    root.querySelector("#ukLoadPresetsBtn")?.addEventListener("click", () => {
      void populatePresets(false);
    });

    root.querySelector("#ukSaveConfigBtn")?.addEventListener("click", async () => {
      try {
        const result = await saveConfig(readFormConfig());
        const msg =
          result.mode === "module"
            ? "Saved Ukulele settings (token stored locally in client scope)."
            : "Saved to browser localStorage and ensured runtime updateScene hook is active.";
        setStatus(msg, "success");
        globalThis.ui?.notifications?.info?.(msg);
      } catch (err) {
        const msg = `Failed to save settings: ${err?.message || err}`;
        setStatus(msg, "error");
        globalThis.ui?.notifications?.error?.(msg);
      }
    });

    root.querySelector("#ukBindSceneBtn")?.addEventListener("click", async () => {
      if (!targetScene) return;
      const presetName = String(presetInput?.value || presetSelect?.value || "").trim();
      const sfxUrl = String(sfxInput?.value || "").trim();
      try {
        if (presetName) {
          await targetScene.setFlag("gygax75", "ukulelePreset", presetName);
        } else {
          await targetScene.unsetFlag("gygax75", "ukulelePreset");
        }
        if (sfxUrl) {
          await targetScene.setFlag("gygax75", "ukuleleSfx", sfxUrl);
        } else {
          await targetScene.unsetFlag("gygax75", "ukuleleSfx");
        }
        const msg = `Saved audio binding for "${targetScene.name}".`;
        setStatus(msg, "success");
        globalThis.ui?.notifications?.info?.(msg);
      } catch (err) {
        const msg = `Failed to bind scene audio: ${err?.message || err}`;
        setStatus(msg, "error");
        globalThis.ui?.notifications?.error?.(msg);
      }
    });

    root.querySelector("#ukClearSceneBtn")?.addEventListener("click", async () => {
      if (!targetScene) return;
      try {
        await targetScene.unsetFlag("gygax75", "ukulelePreset");
        await targetScene.unsetFlag("gygax75", "ukuleleSfx");
        if (targetScene.flags?.[MODULE_ID]?.ukulelePreset) {
          await targetScene.unsetFlag(MODULE_ID, "ukulelePreset");
        }
        if (targetScene.flags?.[MODULE_ID]?.ukuleleSfx) {
          await targetScene.unsetFlag(MODULE_ID, "ukuleleSfx");
        }
        if (presetInput) presetInput.value = "";
        if (presetSelect) presetSelect.value = "";
        if (sfxInput) sfxInput.value = "";
        const msg = `Cleared audio binding for "${targetScene.name}".`;
        setStatus(msg, "success");
        globalThis.ui?.notifications?.info?.(msg);
      } catch (err) {
        const msg = `Failed to clear scene audio: ${err?.message || err}`;
        setStatus(msg, "error");
        globalThis.ui?.notifications?.error?.(msg);
      }
    });

    root.querySelector("#ukTestPresetBtn")?.addEventListener("click", async () => {
      const presetName = String(presetInput?.value || presetSelect?.value || "").trim();
      if (!presetName) {
        setStatus("Select or type a preset name to test.", "error");
        return;
      }
      try {
        setStatus(`Activating preset "${presetName}"...`);
        await activatePreset(presetName, readFormConfig(), true);
        const msg = `Activated preset "${presetName}".`;
        setStatus(msg, "success");
        globalThis.ui?.notifications?.info?.(msg);
      } catch (err) {
        const msg = `Preset test failed: ${err?.message || err}`;
        setStatus(msg, "error");
        globalThis.ui?.notifications?.warn?.(msg);
      }
    });

    root.querySelector("#ukTestSfxBtn")?.addEventListener("click", async () => {
      const sfxUrl = String(sfxInput?.value || "").trim();
      if (!sfxUrl) {
        setStatus("Enter an SFX URL or local path to test.", "error");
        return;
      }
      try {
        setStatus(`Triggering SFX "${sfxUrl}"...`);
        await fireSfx(sfxUrl, readFormConfig(), true);
        const msg = `Triggered SFX "${sfxUrl}".`;
        setStatus(msg, "success");
        globalThis.ui?.notifications?.info?.(msg);
      } catch (err) {
        const msg = `SFX test failed: ${err?.message || err}`;
        setStatus(msg, "error");
        globalThis.ui?.notifications?.warn?.(msg);
      }
    });

    void populatePresets(true);
  });

  dialog.render({ force: true });
})();
