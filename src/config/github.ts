export const DEFAULT_GITHUB_REPO = 'showcaselab-studio/showcaselab-presets';
const STORAGE_KEY = 'showcaselab-github-repo';
const LEGACY_STORAGE_KEY = 'steamcraft-github-repo';

export function getConfiguredGithubRepo(): string {
  try {
    const saved = (localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY))?.trim();
    if (
      saved &&
      /^[^/\s]+\/[^/\s]+$/.test(saved) &&
      saved !== 'steamcraft-studio/steamcraft-presets'
    ) {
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
