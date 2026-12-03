import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    env: {
      PORT: '3000',
      APP_URL: 'http://localhost:3000',
      JWT_ACCESS_SECRET: 'test_access_secret_key_123456',
      JWT_REFRESH_SECRET: 'test_refresh_secret_key_123456',
      WEBHOOK_SECRET: 'whsec_test_webhook_secret_123456',
    },
  },
});
