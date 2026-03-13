import { create } from 'zustand';
import { readTextFile, writeTextFile, exists, mkdir } from '@tauri-apps/plugin-fs';
import { homeDir, join } from '@tauri-apps/api/path';
import { open } from '@tauri-apps/plugin-shell';

// ── Types ────────────────────────────────────────────────────────

interface LLMSettings {
  provider: 'openai' | 'anthropic' | 'ollama';
  model: string;
  apiKey: string;
  baseUrl: string;
}

interface ToolSettings {
  ivisionEnabled: boolean;
  iauthEnabled: boolean;
  cliEnabled: boolean;
}

interface MemorySettings {
  memoriesPath: string;
}

interface GatewaySettings {
  host: string;
  port: number;
}

interface SettingsData {
  theme: string;
  transparentWindow: boolean;
  llm: LLMSettings;
  tools: ToolSettings;
  memory: MemorySettings;
  gateway: GatewaySettings;
}

interface SettingsState extends SettingsData {
  // General setter
  updateSettings: (partial: Partial<SettingsData>) => void;
  updateLLM: (partial: Partial<LLMSettings>) => void;
  updateTools: (partial: Partial<ToolSettings>) => void;
  updateMemory: (partial: Partial<MemorySettings>) => void;
  updateGateway: (partial: Partial<GatewaySettings>) => void;

  // Legacy setters (for backward compatibility)
  setMemoriesPath: (path: string) => void;
  setTheme: (theme: string) => void;

  // Actions
  initialize: () => Promise<void>;
  openSettingsFile: () => Promise<void>;
}

// ── Defaults ─────────────────────────────────────────────────────

const DEFAULT_SETTINGS: SettingsData = {
  theme: 'system',
  transparentWindow: false,
  llm: {
    provider: 'openai',
    model: 'gpt-4o',
    apiKey: '',
    baseUrl: '',
  },
  tools: {
    ivisionEnabled: true,
    iauthEnabled: true,
    cliEnabled: true,
  },
  memory: {
    memoriesPath: '',  // Will be set to ~/Downloads/memory during init
  },
  gateway: {
    host: '127.0.0.1',
    port: 18793,
  },
};

// ── Persistence ──────────────────────────────────────────────────

const IGENT_DIR = '.igent';
const SETTINGS_FILENAME = 'settings.json';

/** Resolve the settings file path: ~/.igent/settings.json */
async function getSettingsPath(): Promise<string> {
  const home = await homeDir();
  return join(home, IGENT_DIR, SETTINGS_FILENAME);
}

/** Resolve the igent home dir: ~/.igent/ */
async function getIgentDir(): Promise<string> {
  const home = await homeDir();
  return join(home, IGENT_DIR);
}

/** Extract only the data fields (no functions) for serialization */
function extractData(state: SettingsState): SettingsData {
  return {
    theme: state.theme,
    transparentWindow: state.transparentWindow,
    llm: { ...state.llm },
    tools: { ...state.tools },
    memory: { ...state.memory },
    gateway: { ...state.gateway },
  };
}

/** Save settings to ~/.igent/settings.json */
async function saveSettingsToDisk(data: SettingsData): Promise<void> {
  try {
    const igentDir = await getIgentDir();

    // Ensure ~/.igent/ directory exists
    try {
      await mkdir(igentDir, { recursive: true });
    } catch (_) {
      // Ignore if already exists
    }

    const filePath = await getSettingsPath();
    await writeTextFile(filePath, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('Failed to save settings:', error);
  }
}

/** Deep merge settings: existing values are preserved, new defaults are added */
function mergeWithDefaults(loaded: Partial<SettingsData>, defaults: SettingsData): SettingsData {
  return {
    theme: loaded.theme ?? defaults.theme,
    transparentWindow: loaded.transparentWindow ?? defaults.transparentWindow,
    llm: {
      provider: loaded.llm?.provider ?? defaults.llm.provider,
      model: loaded.llm?.model ?? defaults.llm.model,
      apiKey: loaded.llm?.apiKey ?? defaults.llm.apiKey,
      baseUrl: loaded.llm?.baseUrl ?? defaults.llm.baseUrl,
    },
    tools: {
      ivisionEnabled: loaded.tools?.ivisionEnabled ?? defaults.tools.ivisionEnabled,
      iauthEnabled: loaded.tools?.iauthEnabled ?? defaults.tools.iauthEnabled,
      cliEnabled: loaded.tools?.cliEnabled ?? defaults.tools.cliEnabled,
    },
    memory: {
      memoriesPath: loaded.memory?.memoriesPath ?? (loaded as Record<string, unknown>).memoriesPath as string ?? defaults.memory.memoriesPath,
    },
    gateway: {
      host: loaded.gateway?.host ?? defaults.gateway.host,
      port: loaded.gateway?.port ?? defaults.gateway.port,
    },
  };
}

// ── Store ────────────────────────────────────────────────────────

export const useSettingsStore = create<SettingsState>((set, get) => ({
  ...DEFAULT_SETTINGS,

  updateSettings: (partial) => {
    set(partial);
    saveSettingsToDisk(extractData({ ...get(), ...partial } as SettingsState));
  },

  updateLLM: (partial) => {
    const newLLM = { ...get().llm, ...partial };
    set({ llm: newLLM });
    saveSettingsToDisk(extractData(get()));
  },

  updateTools: (partial) => {
    const newTools = { ...get().tools, ...partial };
    set({ tools: newTools });
    saveSettingsToDisk(extractData(get()));
  },

  updateMemory: (partial) => {
    const newMemory = { ...get().memory, ...partial };
    set({ memory: newMemory });
    saveSettingsToDisk(extractData(get()));
  },

  updateGateway: (partial) => {
    const newGateway = { ...get().gateway, ...partial };
    set({ gateway: newGateway });
    saveSettingsToDisk(extractData(get()));
  },

  // Legacy setters
  setMemoriesPath: (path) => {
    set({ memory: { ...get().memory, memoriesPath: path } });
    saveSettingsToDisk(extractData(get()));
  },

  setTheme: (theme) => {
    set({ theme });
    saveSettingsToDisk(extractData(get()));
  },

  initialize: async () => {
    try {
      const filePath = await getSettingsPath();
      const fileExists = await exists(filePath);

      if (fileExists) {
        const content = await readTextFile(filePath);
        try {
          const parsed = JSON.parse(content);
          const merged = mergeWithDefaults(parsed, DEFAULT_SETTINGS);

          // If memoriesPath is still empty, fill with default
          if (!merged.memory.memoriesPath) {
            const { downloadDir } = await import('@tauri-apps/api/path');
            const dlDir = await downloadDir();
            merged.memory.memoriesPath = await join(dlDir, 'memory');
          }

          set(merged);
          // Re-save in case we merged new defaults
          saveSettingsToDisk(merged);
          return;
        } catch (e) {
          console.error('Invalid JSON in settings.json:', e);
        }
      }

      // No file exists — use defaults
      const { downloadDir } = await import('@tauri-apps/api/path');
      const dlDir = await downloadDir();
      const defaultPath = await join(dlDir, 'memory');

      const defaults: SettingsData = {
        ...DEFAULT_SETTINGS,
        memory: { memoriesPath: defaultPath },
      };

      set(defaults);
      saveSettingsToDisk(defaults);
    } catch (error) {
      console.error('Failed to initialize settings store:', error);
    }
  },

  openSettingsFile: async () => {
    try {
      const filePath = await getSettingsPath();

      if (!(await exists(filePath))) {
        await saveSettingsToDisk(extractData(get()));
      }

      await open(filePath);
    } catch (error) {
      console.error('Failed to open settings file:', error);
    }
  },
}));
