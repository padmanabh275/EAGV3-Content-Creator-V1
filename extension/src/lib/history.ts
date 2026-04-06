import type { AnalysisSnapshot, LocalHistoryEntry } from "../types";

const HISTORY_KEY = "cch_local_history_v1";
const DAILY_COUNT_KEY = "cch_daily_gen_count_v1";
const SNAPSHOTS_KEY = "cch_analysis_snapshots_v1";
/** Service worker writes here so the side panel can show shortcut-driven results. */
export const PENDING_PANEL_RESULT_KEY = "cch_pending_panel_result_v1";
const MAX_ENTRIES = 30;
const MAX_SNAPSHOTS = 15;
const FREE_DAILY_CAP = 50;

export async function appendLocalHistory(entry: LocalHistoryEntry): Promise<void> {
  const raw = await chrome.storage.local.get(HISTORY_KEY);
  const list = (raw[HISTORY_KEY] as LocalHistoryEntry[] | undefined) ?? [];
  list.unshift(entry);
  await chrome.storage.local.set({ [HISTORY_KEY]: list.slice(0, MAX_ENTRIES) });
}

export async function bumpDailyGenerationCount(): Promise<{ count: number; cap: number }> {
  const day = new Date().toISOString().slice(0, 10);
  const raw = await chrome.storage.local.get(DAILY_COUNT_KEY);
  const rec = (raw[DAILY_COUNT_KEY] as { day: string; count: number } | undefined) ?? {
    day,
    count: 0,
  };
  const count = rec.day === day ? rec.count + 1 : 1;
  await chrome.storage.local.set({ [DAILY_COUNT_KEY]: { day, count } });
  return { count, cap: FREE_DAILY_CAP };
}

export async function getDailyGenerationCount(): Promise<{ count: number; cap: number }> {
  const day = new Date().toISOString().slice(0, 10);
  const raw = await chrome.storage.local.get(DAILY_COUNT_KEY);
  const rec = (raw[DAILY_COUNT_KEY] as { day: string; count: number } | undefined) ?? {
    day,
    count: 0,
  };
  const count = rec.day === day ? rec.count : 0;
  return { count, cap: FREE_DAILY_CAP };
}

export async function appendAnalysisSnapshot(entry: AnalysisSnapshot): Promise<void> {
  const raw = await chrome.storage.local.get(SNAPSHOTS_KEY);
  const list = (raw[SNAPSHOTS_KEY] as AnalysisSnapshot[] | undefined) ?? [];
  list.unshift(entry);
  await chrome.storage.local.set({ [SNAPSHOTS_KEY]: list.slice(0, MAX_SNAPSHOTS) });
}

export async function listAnalysisSnapshots(): Promise<AnalysisSnapshot[]> {
  const raw = await chrome.storage.local.get(SNAPSHOTS_KEY);
  return (raw[SNAPSHOTS_KEY] as AnalysisSnapshot[] | undefined) ?? [];
}

export async function clearAnalysisSnapshots(): Promise<void> {
  await chrome.storage.local.remove(SNAPSHOTS_KEY);
}
