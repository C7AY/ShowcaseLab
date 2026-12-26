export const DEFAULT_GITHUB_REPO = 'C7AY/ShowcaseLab';
export const DEFAULT_GITHUB_BRANCH = 'main';
export const EXAMPLES_DIR = 'examples';
const STORAGE_KEY = 'showcaselab-github-repo';
const LEGACY_STORAGE_KEY = 'steamcraft-github-repo';

export function getConfiguredGithubRepo(): string {
  try {
    const saved = (localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY))?.trim();
    if (
      saved &&
      /^[^/\s]+\/[^/\s]+$/.test(saved) &&
      saved !== 'steamcraft-studio/steamcraft-presets' &&
      saved !== 'showcaselab-studio/showcaselab-presets'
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

export function buildRepoRawBaseUrl(repo: string, branch = DEFAULT_GITHUB_BRANCH): string {
  const cleaned = repo.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '') || DEFAULT_GITHUB_REPO;
  return `https://raw.githubusercontent.com/${cleaned}/${branch}/${EXAMPLES_DIR}/`;
}

export function buildRepoExamplesTreeUrl(repo: string, branch = DEFAULT_GITHUB_BRANCH): string {
  const cleaned = repo.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '') || DEFAULT_GITHUB_REPO;
  return `https://github.com/${cleaned}/tree/${branch}/${EXAMPLES_DIR}`;
}
