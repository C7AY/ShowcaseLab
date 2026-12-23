export const DEFAULT_GITHUB_REPO = 'steamcraft-studio/steamcraft-presets';
const STORAGE_KEY = 'steamcraft-github-repo';

export function getConfiguredGithubRepo(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)?.trim();
    if (saved && /^[^/\s]+\/[^/\s]+$/.test(saved)) {
      return saved;
    }
  } catch {
    /* ignore storage errors */
  }
  return DEFAULT_GITHUB_REPO;
}

export function saveConfiguredGithubRepo(repo: string): void {
  const cleaned = repo.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
  if (!/^[^/\s]+\/[^/\s]+$/.test(cleaned)) return;
  try {
    localStorage.setItem(STORAGE_KEY, cleaned);
  } catch {
    /* ignore storage errors */
  }
}
