import fs from "node:fs";
import path from "node:path";
import {
  CAMERA_TUNING_SCHEMA,
  HELI_TUNING_SCHEMA,
  P47_TUNING_SCHEMA
} from "../shared/constants.mjs";

export const DEFAULT_LAB_CONFIG_FILENAME = "saved-lab-configs.json";

const SECTION_SCHEMAS = {
  p47: P47_TUNING_SCHEMA,
  heli: HELI_TUNING_SCHEMA,
  camera: CAMERA_TUNING_SCHEMA
};

function pickSchemaKeys(schema, config) {
  const out = {};
  if (!config || typeof config !== "object") return out;
  for (const group of schema) {
    for (const item of group.items) {
      const val = config[item.key];
      if ((typeof val === "number" && Number.isFinite(val)) || typeof val === "boolean") {
        out[item.key] = val;
      }
    }
  }
  return out;
}

/**
 * Persist a lab configuration section into a standalone JSON file without modifying source code.
 */
export function persistLabConfigSection(section, config, filePath) {
  try {
    let existing = {};
    if (fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          existing = parsed;
        }
      } catch {
        existing = {};
      }
    }

    const schema = SECTION_SCHEMAS[section];
    const payload = schema ? pickSchemaKeys(schema, config) : config;
    const nextData = {
      ...existing,
      savedAt: new Date().toISOString(),
      [section]: payload
    };

    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, `${JSON.stringify(nextData, null, 2)}\n`, "utf8");
    return { ok: true, filePath };
  } catch (error) {
    return { ok: false, error };
  }
}
