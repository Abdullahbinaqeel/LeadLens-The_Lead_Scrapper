// Runs before the app renders. Kept in its own file because the security policy blocks inline scripts.
let saved: string | null = null;
try { saved = localStorage.getItem("leadlens-theme"); } catch { /* storage may be off */ }
document.documentElement.dataset.theme = saved ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
export {};
