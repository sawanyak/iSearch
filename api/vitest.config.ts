import { defineConfig } from 'vitest/config';

// Test files share one database and the notification pipeline looks at every profile, so run files one at a time.
export default defineConfig({ test: { fileParallelism: false } });
